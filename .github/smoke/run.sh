#!/bin/bash
set -x
PKG=io.github.taldav12.dopamine
mkdir -p out /tmp/perf
(cd /tmp/perf && npm init -y >/dev/null && npm i ws >/dev/null 2>&1; node --version)
python3 - <<'PY'
import os
os.makedirs('many', exist_ok=True)
b = open('songs/Filler 1.mp3', 'rb').read()
if b[:3] == b'ID3':
    n = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]
    b = b[10 + n:]
b = b[:60000]
def frame(i, t): 
    d = b'\x01' + t.encode('utf-16'); return i.encode() + len(d).to_bytes(4, 'big') + b'\0\0' + d
for i in range(1500):
    al = i // 11; ar = al // 3
    f = frame('TIT2', f'Song {i * 7919 % 100000}') + frame('TPE1', f'Artist {ar}') + frame('TPE2', f'Artist {ar}') + frame('TALB', f'Album {al}') + frame('TRCK', str(i % 11 + 1)) + frame('TCON', ['Pop', 'Rock', 'Folk', 'Jazz', 'Metal'][ar % 5]) + frame('TYER', str(1980 + al % 45))
    n = len(f); s = bytes([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127])
    open(f'many/{i:04}.mp3', 'wb').write(b'ID3\x03\0\0' + s + f + b)
PY
adb install -r Dopamine.apk
adb shell mkdir -p /sdcard/Music/Test
adb push many /sdcard/Music/Test/ | tail -1
adb push "songs/Im a Believer.mp3" /sdcard/Music/Test/ | tail -1
adb shell content call --uri content://media --method scan_volume --arg external_primary
sleep 20
adb shell pm grant $PKG android.permission.READ_MEDIA_AUDIO
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
adb logcat -c
adb shell am start -n $PKG/.MainActivity
sleep 90
timeout 240 node .github/smoke/perf.js 2>&1 | tee out/heart-timing.txt
adb exec-out screencap -p > out/heart-end.png
adb logcat -d > out/logcat-heart.txt
exit 0
