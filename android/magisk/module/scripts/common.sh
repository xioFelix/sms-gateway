PATH=/system/bin:/system/xbin:/product/bin
export PATH
umask 077
S=$(cd "${0%/*}" && pwd) || exit 1
M=${S%/*}
D=/data/adb/sms_gateway_xio
OLD=/data/adb
L=$D/legacy
B=$OLD/service.d
validip() {
    printf '%s\n' "$1" | awk -F. '
    NR != 1 || NF!=4 || $1!="100" || $2<64 || $2>127 {bad=1}
    {for(i=1;i<=NF;i++) if ($i !~ /^[0-9]+$/ || $i>255 || $i ~ /^0[0-9]/) bad=1}
    END {exit bad || NR!=1}'
}
load() {
    peer=$(sed -n 's/^peer=//p' "$D/access.conf")
    localip=$(sed -n 's/^localip=//p' "$D/access.conf")
    validip "$peer" && validip "$localip" && [ "$peer" != "$localip" ]
}
active() { [ -f "$M/service.sh" ] && [ ! -e "$M/disable" ] && [ ! -e "$M/remove" ] && [ ! -e "$D/reverted" ]; }
event() {
    [ ! -f "$D/admin.log" ] || [ "$(stat -c %s "$D/admin.log")" -lt 32768 ] || mv "$D/admin.log" "$D/admin.old"
    echo "$(date '+%F %T') $*" >>"$D/admin.log"
}
