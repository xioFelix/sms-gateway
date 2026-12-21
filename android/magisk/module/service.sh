#!/system/bin/sh
M=${0%/*}
/system/bin/nohup /system/bin/setsid /system/bin/sh "$M/scripts/ctl" boot </dev/null >/dev/null 2>&1 &
