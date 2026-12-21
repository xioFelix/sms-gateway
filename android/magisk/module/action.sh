#!/system/bin/sh
M=${0%/*}
/system/bin/sh "$M/scripts/ctl" summary
/system/bin/sh "$M/scripts/ctl" webui || echo "WebUI X 不可用。可用 scripts/ctl status 和 logs 查看详情。"
