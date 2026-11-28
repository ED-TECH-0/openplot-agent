/*
 * opd.c - OpenPlot guest daemon (protocol OP1)
 *
 * Runs inside the Linux VM, speaks a line-framed base64 protocol on a serial
 * port (default /dev/ttyS0) and executes shell commands for the agent harness.
 *
 * Build inside Alpine (musl, 32-bit):   gcc -Os -static -o /usr/local/bin/opd opd.c
 * Test on a host:                       ./opd -      (uses stdin/stdout instead of a tty)
 *
 * Host -> guest frames (one per line, fields separated by single spaces):
 *   @OP1 <id> X <timeout_ms> <b64 cwd or -> <b64 command>   run `sh -c command`
 *   @OP1 <id> I <b64 data or ->                              write to job stdin ("-" closes stdin)
 *   @OP1 <id> K                                              SIGKILL the job's process group
 *   @OP1 <id> P                                              ping
 * Guest -> host frames:
 *   @OP1 0 READY 1
 *   @OP1 <id> O <b64 chunk>                                  merged stdout+stderr, <=1536 raw bytes
 *   @OP1 <id> E <exit> <signal> <duration_ms> <timed_out>    job finished
 *   @OP1 <id> PONG
 * Exit code 125 means "daemon busy" (all job slots in use).
 * Any line not starting with "@OP1 " is ignored in both directions.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>
#include <sys/wait.h>

#define MAXJOBS 8
#define CHUNK 1536
#define MAXLINE (512 * 1024)

static int ser_in = 0, ser_out = 1;

typedef struct {
    int active, id, out_fd, in_fd, timed_out, term_sent;
    pid_t pid;
    long long start, deadline, kill_at;
} Job;
static Job jobs[MAXJOBS];

static long long now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (long long)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

static size_t b64enc(const unsigned char *in, size_t n, char *out) {
    size_t i = 0, o = 0;
    while (i + 2 < n) {
        unsigned v = (in[i] << 16) | (in[i + 1] << 8) | in[i + 2];
        out[o++] = B64[v >> 18]; out[o++] = B64[(v >> 12) & 63];
        out[o++] = B64[(v >> 6) & 63]; out[o++] = B64[v & 63];
        i += 3;
    }
    if (i + 1 == n) {
        unsigned v = in[i] << 16;
        out[o++] = B64[v >> 18]; out[o++] = B64[(v >> 12) & 63]; out[o++] = '='; out[o++] = '=';
    } else if (i + 2 == n) {
        unsigned v = (in[i] << 16) | (in[i + 1] << 8);
        out[o++] = B64[v >> 18]; out[o++] = B64[(v >> 12) & 63]; out[o++] = B64[(v >> 6) & 63]; out[o++] = '=';
    }
    return o;
}

static int b64val(int c) {
    if (c >= 'A' && c <= 'Z') return c - 'A';
    if (c >= 'a' && c <= 'z') return c - 'a' + 26;
    if (c >= '0' && c <= '9') return c - '0' + 52;
    if (c == '+') return 62;
    if (c == '/') return 63;
    return -1;
}

/* returns decoded length or -1 on malformed input */
static long b64dec(const char *in, unsigned char *out) {
    long o = 0; unsigned acc = 0; int bits = 0;
    for (; *in && *in != '='; in++) {
        int v = b64val((unsigned char)*in);
        if (v < 0) return -1;
        acc = (acc << 6) | v; bits += 6;
        if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 255; }
    }
    return o;
}

static void write_all(const char *b, size_t n) {
    while (n) {
        ssize_t w = write(ser_out, b, n);
        if (w < 0) {
            if (errno == EINTR || errno == EAGAIN) { usleep(1000); continue; }
            return;
        }
        b += w; n -= (size_t)w;
    }
}

static void emitf(const char *fmt, ...) {
    char buf[256];
    va_list ap;
    va_start(ap, fmt);
    int n = vsnprintf(buf, sizeof buf, fmt, ap);
    va_end(ap);
    if (n > 0) write_all(buf, (size_t)n);
}

static void emit_out(int id, const unsigned char *d, size_t n) {
    char *buf = malloc(n * 4 / 3 + 64);
    if (!buf) return;
    int h = sprintf(buf, "@OP1 %d O ", id);
    h += (int)b64enc(d, n, buf + h);
    buf[h++] = '\n';
    write_all(buf, (size_t)h);
    free(buf);
}

static void start_job(int id, long long timeout_ms, const char *cwd, const char *cmd) {
    Job *j = NULL;
    for (int i = 0; i < MAXJOBS; i++) if (!jobs[i].active) { j = &jobs[i]; break; }
    if (!j) { emitf("@OP1 %d E 125 0 0 0\n", id); return; }
    int po[2], pi[2];
    if (pipe2(po, O_CLOEXEC) < 0 || pipe2(pi, O_CLOEXEC) < 0) { emitf("@OP1 %d E 124 0 0 0\n", id); return; }
    pid_t pid = fork();
    if (pid < 0) { emitf("@OP1 %d E 124 0 0 0\n", id); return; }
    if (pid == 0) {
        setsid();
        dup2(pi[0], 0); dup2(po[1], 1); dup2(po[1], 2);
        if (cwd && *cwd && chdir(cwd) != 0) { fprintf(stderr, "opd: cannot cd to %s\n", cwd); _exit(126); }
        setenv("TERM", "dumb", 1); setenv("PAGER", "cat", 1); setenv("GIT_PAGER", "cat", 1);
        setenv("DEBIAN_FRONTEND", "noninteractive", 1); setenv("NO_COLOR", "1", 1);
        execl("/bin/sh", "sh", "-c", cmd, (char *)NULL);
        _exit(127);
    }
    close(po[1]); close(pi[0]);
    fcntl(po[0], F_SETFL, O_NONBLOCK);
    fcntl(pi[1], F_SETFL, O_NONBLOCK);
    memset(j, 0, sizeof *j);
    j->active = 1; j->id = id; j->pid = pid; j->out_fd = po[0]; j->in_fd = pi[1];
    j->start = now_ms();
    j->deadline = timeout_ms > 0 ? j->start + timeout_ms : 0;
}

static Job *find_job(int id) {
    for (int i = 0; i < MAXJOBS; i++) if (jobs[i].active && jobs[i].id == id) return &jobs[i];
    return NULL;
}

static void handle_line(char *line) {
    size_t len = strlen(line);
    while (len && (line[len - 1] == '\r' || line[len - 1] == '\n')) line[--len] = 0;
    char *p = strstr(line, "@OP1 ");
    if (!p) return;
    char *save = NULL;
    strtok_r(p, " ", &save);                       /* magic */
    char *idt = strtok_r(NULL, " ", &save);
    char *cmdt = strtok_r(NULL, " ", &save);
    if (!idt || !cmdt) return;
    int id = atoi(idt);
    switch (cmdt[0]) {
    case 'P': emitf("@OP1 %d PONG\n", id); break;
    case 'K': { Job *j = find_job(id); if (j) kill(-j->pid, SIGKILL); break; }
    case 'I': {
        char *d = strtok_r(NULL, " ", &save);
        Job *j = find_job(id);
        if (!j || !d || j->in_fd < 0) break;
        if (d[0] == '-' && d[1] == 0) { close(j->in_fd); j->in_fd = -1; break; }
        unsigned char *buf = malloc(strlen(d) * 3 / 4 + 4);
        if (!buf) break;
        long n = b64dec(d, buf);
        if (n > 0) { ssize_t w = write(j->in_fd, buf, (size_t)n); (void)w; }
        free(buf);
        break;
    }
    case 'X': {
        char *to = strtok_r(NULL, " ", &save);
        char *cw = strtok_r(NULL, " ", &save);
        char *cm = strtok_r(NULL, " ", &save);
        if (!to || !cw || !cm) { emitf("@OP1 %d E 123 0 0 0\n", id); break; }
        char *cwd = malloc(strlen(cw) * 3 / 4 + 4), *cmd = malloc(strlen(cm) * 3 / 4 + 4);
        if (!cwd || !cmd) { free(cwd); free(cmd); emitf("@OP1 %d E 123 0 0 0\n", id); break; }
        long cl = strcmp(cw, "-") ? b64dec(cw, (unsigned char *)cwd) : 0;
        long ml = b64dec(cm, (unsigned char *)cmd);
        if (cl < 0 || ml < 0) { emitf("@OP1 %d E 123 0 0 0\n", id); free(cwd); free(cmd); break; }
        cwd[cl] = 0; cmd[ml] = 0;
        start_job(id, atoll(to), cwd, cmd);
        free(cwd); free(cmd);
        break;
    }
    default: break;
    }
}

static void finish_job(Job *j, int status) {
    unsigned char buf[CHUNK];
    for (;;) {                                      /* drain whatever is left */
        ssize_t n = j->out_fd >= 0 ? read(j->out_fd, buf, sizeof buf) : 0;
        if (n > 0) emit_out(j->id, buf, (size_t)n); else break;
    }
    if (j->out_fd >= 0) close(j->out_fd);
    if (j->in_fd >= 0) close(j->in_fd);
    int code = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
    int sig = WIFSIGNALED(status) ? WTERMSIG(status) : 0;
    emitf("@OP1 %d E %d %d %lld %d\n", j->id, code, sig, now_ms() - j->start, j->timed_out);
    j->active = 0;
}

int main(int argc, char **argv) {
    signal(SIGPIPE, SIG_IGN);
    const char *dev = argc > 1 ? argv[1] : "/dev/ttyS0";
    if (strcmp(dev, "-") != 0) {
        int fd = open(dev, O_RDWR | O_NOCTTY | O_CLOEXEC);
        if (fd < 0) { perror("opd: open serial"); return 1; }
        struct termios t;
        if (tcgetattr(fd, &t) == 0) {
            cfmakeraw(&t);
            t.c_cflag |= CLOCAL | CREAD;
            t.c_cc[VMIN] = 1; t.c_cc[VTIME] = 0;
            tcsetattr(fd, TCSANOW, &t);
        }
        ser_in = ser_out = fd;
    } else {
        fcntl(0, F_SETFD, FD_CLOEXEC); fcntl(1, F_SETFD, FD_CLOEXEC);
    }
    char *line = malloc(MAXLINE + 1);
    size_t ll = 0; int discarding = 0;
    if (!line) return 1;
    emitf("@OP1 0 READY 1\n");

    for (;;) {
        struct pollfd pf[MAXJOBS + 1];
        int idx[MAXJOBS + 1], np = 0, active = 0;
        pf[np].fd = ser_in; pf[np].events = POLLIN; idx[np] = -1; np++;
        for (int i = 0; i < MAXJOBS; i++) if (jobs[i].active) {
            active++;
            if (jobs[i].out_fd >= 0) { pf[np].fd = jobs[i].out_fd; pf[np].events = POLLIN; idx[np] = i; np++; }
        }
        int r = poll(pf, (nfds_t)np, active ? 25 : 1000);
        if (r < 0 && errno != EINTR) break;

        if (r > 0 && (pf[0].revents & (POLLIN | POLLHUP))) {
            char tmp[4096];
            ssize_t n = read(ser_in, tmp, sizeof tmp);
            if (n == 0) break;                      /* serial closed (stdio test mode) */
            for (ssize_t k = 0; k < n; k++) {
                char c = tmp[k];
                if (c == '\n') {
                    if (!discarding) { line[ll] = 0; handle_line(line); }
                    ll = 0; discarding = 0;
                } else if (!discarding) {
                    if (ll < MAXLINE) line[ll++] = c; else discarding = 1;
                }
            }
        }
        for (int k = 1; k < np; k++) {
            if (r > 0 && (pf[k].revents & (POLLIN | POLLHUP | POLLERR))) {
                Job *j = &jobs[idx[k]];
                unsigned char buf[CHUNK];
                ssize_t n = read(j->out_fd, buf, sizeof buf);
                if (n > 0) emit_out(j->id, buf, (size_t)n);
                else if (n == 0) { close(j->out_fd); j->out_fd = -1; }
            }
        }
        long long t = now_ms();
        for (int i = 0; i < MAXJOBS; i++) {
            Job *j = &jobs[i];
            if (!j->active) continue;
            int status;
            pid_t w = waitpid(j->pid, &status, WNOHANG);
            if (w == j->pid) { finish_job(j, status); continue; }
            if (j->deadline && t > j->deadline && !j->term_sent) {
                j->timed_out = 1; j->term_sent = 1; j->kill_at = t + 1500;
                kill(-j->pid, SIGTERM);
            } else if (j->term_sent && t > j->kill_at) {
                kill(-j->pid, SIGKILL);
                j->kill_at = t + 1500;
            }
        }
    }
    return 0;
}
