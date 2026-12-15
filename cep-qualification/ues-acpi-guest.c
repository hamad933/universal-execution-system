#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/input.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/reboot.h>
#include <termios.h>
#include <unistd.h>
int main(void) {
    setvbuf(stdout, NULL, _IONBF, 0);
    char boot[128] = "unknown";
    FILE *f = fopen("/proc/sys/kernel/random/boot_id", "r");
    if (f) { if (fgets(boot, sizeof(boot), f)) boot[strcspn(boot, "\r\n")] = 0; fclose(f); }
    printf("CEP_GUEST_BOOT %s\n", boot);
    struct pollfd p[32]; int n = 0;
    for (int retry=0; retry<30 && n==0; retry++) {
      for (int i=0; i<32; i++) {
        char path[64]; snprintf(path,sizeof(path),"/dev/input/event%d",i);
        int fd=open(path,O_RDONLY|O_NONBLOCK);
        if(fd<0) continue;
        unsigned long keys[(KEY_MAX+1+8*sizeof(unsigned long)-1)/(8*sizeof(unsigned long))];
        memset(keys,0,sizeof(keys));
        if(ioctl(fd,EVIOCGBIT(EV_KEY,sizeof(keys)),keys)>=0 &&
          (keys[KEY_POWER/(8*sizeof(unsigned long))] & (1UL<<(KEY_POWER%(8*sizeof(unsigned long)))))) {
          p[n++]=(struct pollfd){.fd=fd,.events=POLLIN};
        } else close(fd);
      }
      if(!n) sleep(1);
    }
    printf("CEP_GUEST_ACPI_READY %s devices=%d\n",boot,n);
    unsigned long tick=0;
    while(1) {
      if(poll(p,n,1000)>0) for(int i=0;i<n;i++) if(p[i].revents&POLLIN) {
        struct input_event e;
        while(read(p[i].fd,&e,sizeof(e))==sizeof(e)) {
          if(e.type==EV_KEY && e.code==KEY_POWER && e.value==1) {
            printf("CEP_GUEST_ACPI_BUTTON %s\n",boot);
            sync();
            printf("CEP_GUEST_CLEAN_SHUTDOWN %s\n",boot);
            tcdrain(STDOUT_FILENO); usleep(300000);
            reboot(RB_POWER_OFF);
            printf("CEP_GUEST_POWEROFF_ERROR %d\n",errno);
          }
        }
      }
      printf("CEP_GUEST_HEARTBEAT %s %lu\n",boot,++tick);
    }
}
