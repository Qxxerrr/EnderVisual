# Знімки екранів лаунчера з віртуального телефона (розмір як у Galaxy S26).
P=ua.endervisual.launcher.debug
mkdir -p look
shot() { sleep "${2:-3}"; adb exec-out screencap -p > "look/$1.png"; }
tap() {
  adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1
  adb pull /sdcard/u.xml "look/$1.xml" > /dev/null 2>&1
  xy=$(python3 - "$1" "$2" <<'P'
import re,sys
s=open(f'look/{sys.argv[1]}.xml',encoding='utf8').read()
m=re.search(r'(?:resource-id="[^"]*/%s"|text="%s")[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"'%(sys.argv[2],sys.argv[2]),s)
print((int(m[1])+int(m[3]))//2,(int(m[2])+int(m[4]))//2) if m else print('')
P
)
  echo "$1 $2 -> $xy"; [ -n "$xy" ] && adb shell input tap $xy
}
turn() { adb shell cmd window user-rotation lock $1; }
turn 0
adb shell cmd locale set-app-locales $P --locales ru-RU || true
adb install -g app_mojo/build/outputs/apk/full/debug/*.apk
adb shell cmd locale set-app-locales $P --locales ru-RU || true
adb logcat -c
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1
shot 01-start 15
tap 02 setting_button; shot 02-portrait 60
turn 1; sleep 5
tap 03 setting_button; shot 03-land 5
tap 04 mc_version_spinner; shot 04-versions
adb shell input keyevent 4; sleep 1
tap 10 mc_version_spinner; sleep 2; tap 10b "Создать новую установку"; sleep 3; tap 10c vanilla_profile; shot 10-new 4
adb shell input keyevent 4; sleep 2; adb shell input keyevent 4; sleep 2
tap 06 setting_button; shot 06-settings
tap 09 "Настройки управления"; shot 09-gestures 4
adb shell input keyevent 4; sleep 1
adb shell input keyevent 4; sleep 2
turn 0
sleep 4; tap 07 setting_button; shot 07-home 4
tap 05 news_button; shot 05-mods 12
adb shell input keyevent 4; sleep 2
tap 08 play_button; shot 08-play 4
adb shell run-as $P ls -R files instances 2>/dev/null | head -100 > look/files.txt
adb shell "ls -R /sdcard/Android/data/$P/files" 2>/dev/null | grep -iE "nustr|fabric|ender|instance|1\.21" | head -60 >> look/files.txt
adb logcat -d | grep -iE "AndroidRuntime|EnderVisual|FATAL|endervisual" | tail -200 > look/log.txt
