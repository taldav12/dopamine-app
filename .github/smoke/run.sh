#!/bin/bash
# Clicks through the app on the emulator. Taps are given in dp and converted to pixels.
set -x
PKG=io.github.taldav12.dopamine
OUT=out
mkdir -p $OUT

SIZE=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1)
W=${SIZE%x*}; H=${SIZE#*x}
DENSITY=$(adb shell wm density | grep -oE '[0-9]+' | tail -1)
echo "screen ${W}x${H} @ ${DENSITY}dpi" | tee $OUT/screen.txt
px() { echo $(( $1 * DENSITY / 160 )); }
# Positions measured from the app layout (dp); TOP is the status bar above the app.
TOP=48
tap() { adb shell input tap $(px $1) $(px $(( $2 + TOP ))); sleep ${3:-2}; }
tapx() { adb shell input tap $1 $2; sleep ${3:-2}; }
shot() { adb exec-out screencap -p > $OUT/$1.png; adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/$1.xml >/dev/null 2>&1; }
# Tap the center of the first on-screen element whose text matches
tapText() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml /tmp/ui.xml >/dev/null 2>&1
  B=$(python3 - "$1" <<'PY'
import re, sys
x = open('/tmp/ui.xml', encoding='utf-8').read()
for m in re.finditer(r'<node [^>]*?(?:text|content-desc)="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x):
    if m.group(1).strip().lower() == sys.argv[1].lower():
        a, b, c, d = map(int, m.groups()[1:]); print((a + c) // 2, (b + d) // 2); break
PY
)
  if [ -n "$B" ]; then adb shell input tap $B; sleep ${2:-2}; echo "tapped '$1' at $B"; else echo "NOT FOUND: '$1'"; return 1; fi
}

adb install -r Dopamine.apk
adb shell mkdir -p /sdcard/Music/Test
for f in songs/*.mp3; do adb push "$f" /sdcard/Music/Test/ >/dev/null; done
adb shell content call --uri content://media --method scan_volume --arg external_primary
sleep 5
adb shell pm grant $PKG android.permission.READ_MEDIA_AUDIO
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
adb logcat -c

# Let the emulator finish its own start-up work first.
sleep 30
adb shell am start -n $PKG/.MainActivity
sleep 30
adb shell dumpsys window | grep -E "mCurrentFocus" | tee $OUT/focus.txt
shot 01-home

# Library, then the albums list
tap 154 786 2
tapText "albums" 2 || tap 120 88 2
shot 01-library

# Songs with several genres are in each of them: Folk has "Low Tide" and "Golden Hour".
tapText "genres" 3
shot 01b-genres
tapText "Folk" 3
shot 01c-genre-folk
adb shell input keyevent KEYCODE_BACK; sleep 2
tap 154 786 2

# "Low Tide" has these words in the lyrics inside its file; the rest is looked up online.
tapText "Search" 3
adb shell input text "every%swindow%shums"; sleep 3
shot 01d-search-lyrics
adb shell input keyevent KEYCODE_BACK; sleep 2
adb shell input keyevent KEYCODE_BACK; sleep 2
shot 01e-after-search
tap 154 786 2
tap 141 86 2

tap 303 302 3
shot 02-album

# The big play button at the top of the album page
tapText "Play" 5 || tap 368 430 5
shot 03-playing

sleep 65
tap 180 725 3
shot 04-now-playing
# Seek: tap the progress slider at 80% and check the time jumps there
tap 312 626 4
shot 04b-seeked
# Skip quickly through songs, from now playing and then from the mini player
rapid() { local cmd=""; for i in $(seq 1 12); do cmd="$cmd input tap $(px $1) $(px $(( $2 + TOP )));"; done; adb shell "$cmd"; sleep 4; }
rapid 292 710
shot 04c-rapid-now-playing
adb shell input keyevent KEYCODE_BACK; sleep 2
rapid 385 719
shot 04d-rapid-mini

adb shell cmd statusbar expand-notifications; sleep 3
shot 05-notification
adb shell cmd statusbar collapse; sleep 2

tap 257 786 3
shot 06-stats

tapText "Top lists" 2 || tap 157 72 2
shot 07-stats-top-lists

# Settings is the last tab in the bottom bar
tapText "Settings" 3 || tap 360 786 3
shot 08-settings

# A song's menu, then its details: the values come from the file itself (Library is still on the album)
tap 154 786 3
tapText "Song options" 3 || tap 384 483 3
shot 08c-song-menu
tap 120 775 3 # by position: the screen can't be read as text while the progress bar moves
shot 08d-song-details
adb shell input swipe $(px 200) $(px 700) $(px 200) $(px 250) 300; sleep 2
shot 08e-song-details-end
adb shell input keyevent KEYCODE_BACK; sleep 2

# Screen off and on: playback should keep going
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell input keyevent KEYCODE_POWER; sleep 20
adb shell input keyevent KEYCODE_WAKEUP; sleep 3
shot 09-lockscreen
adb shell input keyevent KEYCODE_MENU; sleep 2
adb shell dumpsys media_session | grep -E "state=|description=" | head -10 > $OUT/media-session.txt

adb shell am start -n $PKG/.MainActivity; sleep 4
tap 154 786 3
tapText "folders" 3 || tap 380 88 3
shot 10-folders
tapText "songs" 2 || tap 230 88 2
shot 11-songs
tap 51 786 2
shot 12-home-after-playing

# "Previous" from the notification or widget in the first seconds goes to the song before, also
# right after a song the app itself started. Expected: another song, then the first one again.
now() { adb shell dumpsys media_session | grep -E "description=" | head -1 >> $OUT/previous-button.txt; }
now
adb shell input tap $(( W - $(px 21) )) $(px $(( 725 + TOP ))); sleep 1
now
adb shell cmd media_session dispatch previous; sleep 2
now

# Background playback: start near the end of a song, lock the screen, and check the app keeps
# lining up the following songs (setNext/load) while it is not on screen.
tap 180 725 3
tap 371 626 2
adb shell log -t SmokeTest "background test start"
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell input keyevent KEYCODE_POWER; sleep 30
# Media "next" 25 times and "previous" once while locked, like the widget or lock screen buttons.
# More than the queue holds, so it also checks the player starts over by itself.
for i in $(seq 1 25); do adb shell cmd media_session dispatch next; sleep 1; done
adb shell log -t SmokeTest "skipped 25 songs while locked"
adb shell dumpsys media_session | grep -E "description=" | head -3 > $OUT/background-after-skips.txt || true
adb shell cmd media_session dispatch previous; sleep 20
adb shell dumpsys activity processes > $OUT/processes.txt 2>&1 || true
adb shell ps -A -o PID,S,NAME > $OUT/ps.txt 2>&1 || true
adb shell log -t SmokeTest "background test end"
adb shell input keyevent KEYCODE_WAKEUP; sleep 2
adb logcat -d -s SmokeTest:I DopaminePlayer:I > $OUT/background-player.txt || true
adb shell dumpsys media_session | grep -E "description=" | head -3 > $OUT/background-session.txt || true
adb shell am start -n $PKG/.MainActivity; sleep 4
shot 08b-reopened-after-background

# The queue: holding a song's handle must not open its menu, and holding then moving drags the song
tap 377 783 3
shot 15-queue
ROW=$(px $(( 300 + TOP ))); GRIP=$(( W - $(px 26) ))
adb shell input swipe $GRIP $ROW $GRIP $ROW 1500; sleep 2
shot 15b-queue-handle-held
adb shell input draganddrop $GRIP $ROW $GRIP $(( ROW + $(px 130) )) 1500; sleep 2
shot 15c-queue-song-moved
tap 377 783 2

# Crossfade: on, then let songs of an album reach their end. In order they are kept as recorded at
# first (no blend); with that switched off, they blend. The last blend is paused halfway for 4
# seconds. crossfade.txt says when each blend starts and ends (5 seconds apart, 9 for the last one),
# crossfade-session.txt which song plays, and crossfade-audio-*.txt which players make sound.
audioPlayers() { adb shell dumpsys audio | grep -E "AudioPlaybackConfiguration" | grep -i "$(adb shell pidof $PKG)" > $OUT/crossfade-audio-$1.txt; }
blends() { adb logcat -d -s DopaminePlayer:I | grep -c "blending for"; }
nearEnd() {
  adb shell cmd media_session dispatch next; sleep 2
  adb shell log -t SmokeTest "crossfade $1: jump to near the end"
  echo "$1" >> $OUT/crossfade-session.txt
  local before=$(blends)
  tap 344 626 0
  for i in $(seq 1 30); do
    adb shell dumpsys media_session | grep -E "description=|state=PlaybackState" | head -2 | cut -c1-110 >> $OUT/crossfade-session.txt
    if [ "$(blends)" != "$before" ]; then
      audioPlayers $1
      adb exec-out screencap -p > $OUT/18-crossfade-$1.png
      if [ $1 = pause ]; then
        adb shell cmd media_session dispatch pause; sleep 1; audioPlayers paused; sleep 3
        adb shell cmd media_session dispatch play
      fi
      sleep 8; break
    fi
    sleep 0.5
  done
  adb shell dumpsys media_session | grep -E "description=|state=PlaybackState" | head -2 | cut -c1-110 >> $OUT/crossfade-session.txt
}
# Everything by position: the screen can't be read reliably here.
adb shell am force-stop $PKG; sleep 2
adb shell am start -n $PKG/.MainActivity; sleep 12
tap 360 786 3
# Clear of the bottom bar.
adb shell input swipe $(px 200) $(px 600) $(px 200) $(px 528) 1500; sleep 2
tap 200 670 3
shot 17-crossfade-setting
tap 154 786 3
tap 141 86 3
tap 303 212 4
tap 368 410 4
tap 180 725 3
nearEnd album
adb shell input keyevent KEYCODE_BACK; sleep 2
tap 360 786 3
# Further down than the screen shows, behind the player.
adb shell input swipe $(px 200) $(px 650) $(px 200) $(px 286) 1500; sleep 2
tap 200 512 3
shot 17b-crossfade-albums-too
tap 180 725 3
nearEnd blend
nearEnd pause
adb shell input keyevent KEYCODE_BACK; sleep 2
adb logcat -d -s SmokeTest:I DopaminePlayer:I AndroidRuntime:E > $OUT/crossfade.txt || true

# The bars that move with the music. They need the phone's animations, which this emulator starts
# without. The test songs are single tones, so one or two bars stand up, others for each song.
adb shell settings put global animator_duration_scale 1
adb shell am force-stop $PKG; sleep 2
adb shell am start -n $PKG/.MainActivity; sleep 12
tap 154 786 3
tap 141 86 3
tap 303 212 4
tap 368 410 4
tap 180 725 4
frame() { adb exec-out screencap -p > $OUT/19-bars-$1.png; }
frame playing
adb shell cmd media_session dispatch next; sleep 3; frame next-song
tap 312 626 3; frame seeked
adb shell cmd media_session dispatch pause; sleep 3; frame paused
adb shell cmd media_session dispatch play; sleep 3; frame playing-again
tap 200 240 2; frame off
tap 200 240 3; frame on-again
adb shell input keyevent KEYCODE_BACK; sleep 2
adb shell settings put global animator_duration_scale 0

# Sideways, then with Android's largest text
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1; sleep 4
shot 13-sideways
tapText "Library" 3
shot 13b-sideways-library
adb shell settings put system user_rotation 0; sleep 3
adb shell settings put system font_scale 2.0; sleep 12
shot 14-largest-text
tapText "Settings" 3
shot 14b-largest-text-settings
adb shell settings put system font_scale 1.0; sleep 2

# Broken songs: three files turn to nonsense. "Next" has to pass over them, and the music goes on.
head -c 200000 /dev/urandom > broken.mp3
for i in 3 4 5; do adb push broken.mp3 "/sdcard/Music/Test/Filler $i.mp3" >/dev/null; done
: > $OUT/broken-songs.txt
for i in $(seq 1 15); do
  adb shell cmd media_session dispatch next; sleep 2
  adb shell dumpsys media_session | grep -E "description=|state=PlaybackState" | head -2 >> $OUT/broken-songs.txt
done
shot 16-after-broken-songs

adb shell content query --uri content://media/external/audio/media --projection title:year:genre > $OUT/mediastore-years.txt || true
adb logcat -d > $OUT/logcat-full.txt
grep -E "DopamineScan" $OUT/logcat-full.txt > $OUT/scan-fallback.txt || true
grep -iE "Capacitor|chromium|AndroidRuntime|FATAL|ExoPlayer|PlaybackService|MediaSession|Dopamine|console|Player command|went wrong" $OUT/logcat-full.txt | grep -v "OnlineAlbumArtworkGetter" | tail -400 > $OUT/logcat.txt
# GitHub refuses empty files, which would fail the whole run (scan-fallback.txt can be empty).
find $OUT -type f -empty -delete
exit 0
