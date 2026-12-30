# Issue
The usb 2.0 cameras are being over-allocated usb bandwidth when being run in mjpeg mode, which is limiting the number of cameras we can run from each usb controller. 

---

# Fix
This kernel patch is applied to the uvcvideo kernel module responsible for mjpeg usb video streaming. This changes the lets us reuse as much pre-compiled kernel as possible, while only compiling what changes. It only applies to linux 7.

---

# Usage
You must `nixos-rebuild switch` and then reboot for this patch to work.

To try different **options uvcvideo mjpeg_bpp**, you do not need to nixos-rebuild switch every time but you must reboot. Create `/etc/modprobe.d/99-temp.conf` and add your kernel module options there. They will override the nixos options for the sake of testing.

---

# Background
There are 2 types of usb streaming. *Bulk* and *isochronous*. In bulk mode, the cameras will request as much usb bandwidth from the kernel as it needs. In isochronous mode, the cameras offer *alternate* bandwidth profiles for the bandwidth the camera wants, and the kernel will pre-allocate the bandwidth for the selected profile. **Most cameras are isochronous**, they will request the kernel to use allocate the maximum profile.

## Example OV5640

| Alternate setting | Packet size | Transactions | Bandwidth |
| :--- | :---: | :---: | ---: |
| 1 | 128 B | 1 | 1.024 MB/s |
| 2 | 512 B | 1 | 4.096 MB/s |
| 3 | 1024 B | 1 | 8.192 MB/s |
| 4 | 768 B | 2 | 12.288 MB/s |
| 5 | 1024 B | 2 | 16.384 MB/s |
| 6 | 896 B | 3 | 21.504 MB/s |
| 7 | 1024 B | 3 | 24.576 MB/s |


## History
The kernel may can override the camera's request and select a different alternate setting. There is an old uvcvideo out-of-tree patch that let the kernel select alternate settings based on bits-per-pixel. Because of jpeg's compression efficiency, 1 bpp will work for most cameras, and 2 bpp is guaranteed to work. This patch is completely vibe-coded to be modified to function at **bpp/1024**.

## Why this helps
USB 2.0 has a maximum bandwidth of **60MB/s**, with approximately **40MB/s** being the safe limit to use. Without patching uvcvideo, the camera will request **24.576MB/s**. After patching uvcvideo, it uses **8.192MB/s**. We can run triple the cameras for free.

## Conditions
You may select a bpp less than 1024, but it is not always compatible with all your cameras. This is a global bitrate selector. Microsoft lifecams barely function at 1024 bpp, but new-gen cameras fare better.

Check alternate settings with: `sudo lsusb -v -s bus:device`
