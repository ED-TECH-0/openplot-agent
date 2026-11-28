FROM docker.io/i386/alpine:3.21.0

ENV KERNEL=virt

RUN apk add --no-cache \
    openrc alpine-base agetty alpine-conf linux-${KERNEL} linux-firmware-none \
    busybox-extras bash coreutils findutils grep sed gawk diffutils patch \
    tar gzip unzip python3 py3-pip nodejs npm git make gcc g++ musl-dev \
    sqlite jq ripgrep nano vim curl

COPY opd.c /tmp/opd.c
RUN gcc -Os -static -Wall -Wextra -o /usr/local/bin/opd /tmp/opd.c && rm /tmp/opd.c

RUN mkdir -p /workspace /skills /tmp/.op && chmod 1777 /tmp /tmp/.op
COPY AGENTS.vm.md /workspace/AGENTS.md

RUN echo "root:" | chpasswd && setup-hostname localhost
RUN sed -i 's|getty 38400 tty1|agetty --autologin root tty1 linux|' /etc/inittab \
    && sed -i '/^ttyS0/d' /etc/inittab \
    && echo 'ttyS0::respawn:/usr/local/bin/opd /dev/ttyS0' >> /etc/inittab

RUN for i in devfs dmesg mdev hwdrivers; do rc-update add $i sysinit; done \
    && for i in hwclock modules sysctl hostname syslog bootmisc; do rc-update add $i boot; done \
    && rc-update add killprocs shutdown

# Generate initramfs with 9p + virtio modules for bzimage_initrd_from_filesystem
RUN mkinitfs -F "base virtio 9p" $(cat /usr/share/kernel/${KERNEL}/kernel.release)
