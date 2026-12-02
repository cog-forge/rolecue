# N-3 spoken answer fixtures

Prepare about 30 short English answers of 15–40 seconds each. Use synthetic interview content and avoid personal data, credentials, or company material. Record your own voice with consent, or use an offline speech synthesizer. Keep the audio local to the approved test runners.

Place each answer in this directory as a mono, 16 kHz, 16-bit PCM WAV. Use filenames such as `answer-01.wav`, with a leading letter or digit and only letters, digits, dots, underscores and hyphens. The harness visits files in lexical order and reports when it cycles. The audio files are Git-ignored.

Convert an existing recording and verify its format with FFmpeg and ffprobe:

```sh
ffmpeg -i recording.m4a -vn -ac 1 -ar 16000 -c:a pcm_s16le answer-01.wav
ffprobe -v error -select_streams a:0 \
  -show_entries stream=codec_name,sample_rate,channels,bits_per_sample:format=duration \
  -of default=noprint_wrappers=1 answer-01.wav
```

Expect `pcm_s16le`, `16000`, one channel and 16 bits. Check that the recording contains intelligible speech and that the length is 15–40 seconds. For a local run with the fake STT only, this creates a short tone:

```sh
ffmpeg -f lavfi -i 'sine=frequency=440:sample_rate=16000:duration=0.5' \
  -ac 1 -c:a pcm_s16le n3-local-tone.wav
```
