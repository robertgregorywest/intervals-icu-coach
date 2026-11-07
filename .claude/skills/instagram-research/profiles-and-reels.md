# Profiles and reels

For a profile URL (`instagram.com/<user>/`) or any post that is a video (`/reel/`, or an `.mp4`
in the download). A coach's profile is mostly reels: the caption is a teaser and the substance is
spoken, so expect to transcribe.

Needs `ffmpeg`, `whisper-cli` and `yt-dlp` (laptop: `brew install ffmpeg whisper-cpp yt-dlp`). The
model lives at `~/.cache/whisper-cpp/ggml-base.en.bin`; fetch it there once if missing:

```bash
M=~/.cache/whisper-cpp/ggml-base.en.bin
[ -f "$M" ] || { mkdir -p ~/.cache/whisper-cpp && curl -sL -o "$M" \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin; }
```

In a cloud session without these tools, report from captions alone and say the reels went unread.

## 1. Export cookies once

Each `--cookies-from-browser chrome` call re-reads Chrome's whole cookie store, which is slow.
Export once and load the file on every later call:

```bash
CK=~/.config/gallery-dl/instagram-cookies.txt
gallery-dl --cookies-from-browser chrome --cookies-export "$CK" --simulate \
  "https://www.instagram.com/<user>/posts/" --post-range 1
COOKIES=(--cookies "$CK")
```

## 2. Captions first, in one call

```bash
U=<user>; N=100
D=/abs/path/to/repo/docs/personal/instagram/$U; mkdir -p "$D"
gallery-dl -j "${COOKIES[@]}" --post-range 1-$N \
  "https://www.instagram.com/$U/posts/" > "$D/all.json"
jq -r '[.[] | select(.[0]==3) | .[2]] | unique_by(.post_shortcode) | sort_by(.date) | reverse
  | .[] | "### \(.date[0:10]) \(.post_shortcode) [\(.extension)]\n\(.description)\n"' \
  "$D/all.json" > "$D/captions.md"
```

Read `captions.md` and triage: drop sponsored posts (paid partnership, discount codes) and
personal posts, and keep the shortcodes whose topic bears on the coaching skills.

## 3. Download media in one profile call

Fetch everything for the range in a **single profile call**, then work only on the kept
shortcodes. One profile call read 100 posts without a block; a loop of per-post requests hit login
redirects after 31, and a retry ten minutes later got nothing.

```bash
gallery-dl -D "$D/media" --write-metadata "${COOKIES[@]}" --post-range 1-$N \
  "https://www.instagram.com/$U/posts/"
```

If the range is large and only a few posts matter, `--post-filter "post_shortcode in ('A','B')"`
keeps it to one call.

## 4. Transcribe reels

```bash
M=~/.cache/whisper-cpp/ggml-base.en.bin
for f in "$D"/media/*.mp4; do
  [ -s "${f%.mp4}.txt" ] && continue
  ffmpeg -loglevel error -y -i "$f" -ar 16000 -ac 1 -c:a pcm_s16le "${f%.mp4}.wav" \
    && whisper-cli -m "$M" -f "${f%.mp4}.wav" -nt -np 2>/dev/null > "${f%.mp4}.txt"
  rm -f "${f%.mp4}.wav"
done
```

Map each transcript to its post through the `.json` sidecar (`post_shortcode`). Whisper mangles
names and jargon ("over-unters", "Evoke Bike"); correct from context and the caption.

**Silent reel** (ffmpeg reports no audio stream): the words are usually burned into the video.
Make contact sheets and read them with `Read`:

```bash
ffmpeg -loglevel error -i "$f" -vf "fps=1/4,scale=480:-1,tile=4x2" "${f%.mp4}_tile_%02d.jpg"
```

## 5. Follow the source

A reel that says "full video on YouTube" or "on the podcast" is a teaser; the detail is in the
long form. List the creator's channel and match by title and upload date (the week before the
reel):

```bash
yt-dlp --flat-playlist --playlist-end 40 --print "%(id)s | %(title)s" \
  "https://www.youtube.com/@<channel>/videos"
```

YouTube subtitles often return 429, so go straight to audio:

```bash
Y=/abs/path/to/repo/docs/personal/youtube/<id>; mkdir -p "$Y"
yt-dlp -q -f bestaudio -x --audio-format wav --postprocessor-args "ffmpeg:-ar 16000 -ac 1" \
  -o "$Y/audio.%(ext)s" "https://www.youtube.com/watch?v=<id>"
whisper-cli -m "$M" -f "$Y/audio.wav" -nt -np 2>/dev/null > "$Y/transcript.txt"
```
