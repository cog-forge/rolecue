# WS-4 Research — Newer / Better 3D & AI Interviewer Avatar Options

> **Owner**: Tô Chí Bảo (`SE190084`) · **Workstream**: `WS-4`  
> **Tracker**: [POST_REVIEW_TRACKER.md](../POST_REVIEW_TRACKER.md)  
> **Note**: **Ready Player Me** shut down its public avatar platform after Netflix's acquisition and is excluded from this list.

---

## 1. Current RoleCue Implementation Summary

- **Asset Pipeline**: Avaturn GLB T2 → Blender headless + VRM Add-on → **VRM 1.0** stored in private S3 ([KAN-122-GLB-TO-VRM-SPEC.md](../docs/KAN-122-GLB-TO-VRM-SPEC.md)).
- **Frontend Renderer**: Client-side **Three.js + `@pixiv/three-vrm`** in `frontend/src/components/avatar-viewer/avatar-canvas.tsx` with word-timed lip-sync (`viseme_*` + ARKit mouth/jaw/brow), auto-blink, listening nods, photographic room environments, and server cues (`avatar-director.ts`), mounted in `frontend/src/features/interview/components/interviewer-avatar.tsx`.
- **Runtime Cost**: **\$0 / minute** (renders in browser GPU; only Azure Neural TTS audio is billed).

---

## 2. Option Group A — Better 3D Avatars (`$0/min` Runtime, Fits Three.js + VRM)

Best fit for keeping **\$0/min rendering cost**, **Avatar Studio / Marketplace**, and the thesis title (*"3D Virtual Interviewer"*).

| Tool / Source | Style & Output | Free Tier / License | Fit for RoleCue |
|---|---|---|---|
| **MetaPerson (Avatar SDK)** | Realistic or stylized selfie-to-3D (`GLB` / `glTF` / `FBX`) + Web SDK | Free personal / dev tier | Closest drop-in upgrade to Avaturn for realistic selfie-to-3D avatars. |
| **VRoid Studio + VRoid Hub** | Clean stylized 3D (`VRM 1.0` native, built-in A/I/U/E/O lip-sync + blink) | **100% Free** | Works **directly** in `AvatarCanvas` (`@pixiv/three-vrm`) with zero Blender conversion. |
| **M3-org CharacterStudio** *(GitHub)* | Open-source React + Three.js modular avatar builder (`VRM` / `GLB`) | **100% Free (MIT)** | Self-hostable web builder; merges meshes/textures to 1 draw call for smoother FPS. |
| **Grab3D Character Mixer** | Stylized rigged modular characters (`VRM 1.0` / `GLB`) | **100% Free (CC0)** | Instant public-domain VRM 1.0 test models with no account or license issues. |
| **Open Source Avatars** (`opensourceavatars.com`) | Curated ready-made `VRM` catalog | **100% Free (CC0 / CC-BY)** | Fast way to source diverse corporate/stylized VRM 1.0 models immediately. |
| **Streamoji** | Photo-to-3D web avatar SDK (RPM successor) | Developer tier | Built specifically for live web/mobile apps. |
| **Meshy.ai** | AI text/image → rigged 3D (`GLB` / `FBX`) | Free monthly credits | Generate custom corporate characters, then convert to VRM. |
| **TalkingHead (`met4citizen/TalkingHead`)** | Open-source Three.js lip-sync + full-body gesture library | **100% Free (MIT)** | Reference for upgrading `avatar-director.ts` expressions, gaze, and natural motion. |

### Quick Visual Upgrade to Existing `AvatarCanvas` (`$0` cost)
- Enable **ACESFilmic tone mapping** + cleaner **3-point studio / HDRI rim lighting**.
- Tighter **head-and-shoulders framing** with subtle idle breathing & micro-movements.
- Export higher-detail **business/corporate-attire** VRM 1.0 models with full ARKit blendshapes.

---

## 3. Option Group B — Cloud Real-Time Photorealistic Avatars (WebRTC Video)

Photorealistic human video streamed via WebRTC. Replace/toggle `<AvatarViewer>` inside `interviewer-avatar.tsx` with a `<video>` track.

| Provider | Strengths | Free Tier / Credits | Cost After Free | Integration Notes |
|---|---|---|---|---|
| **Azure AI Speech Avatar** | Native to your existing **Azure Speech TTS/STT**; studio-quality human presenters | **\$100 Azure for Students** (~200 mins, no card) or **\$200 Azure Free Trial** *(requires S0 tier)* | **\$0.50 / min** *(billed even while idle!)* | Must pause/close WebRTC or play local idle loop between turns to avoid burning credits during silence. |
| **Simli** | Ultra-low latency render-only face; smooth idle loops; takes your existing Azure TTS audio | **~50 free mins / month** recurring | Low (~**\$0.009–\$0.05 / min**) | Best recurring free tier for prototyping with your existing TTS pipeline. |
| **Anam** | High visual realism & low latency; LiveKit/Pipecat ready | **~30 free mins / month** (3-min session cap) | Paid tiers | Short free session cap limits full-length demos. |
| **Tavus (CVI)** | Top-tier lifelike human replicas + conversational perception | **~20 free mins** trial (5-min session cap) | ~\$0.26–\$0.37 / min | Premium realism, high per-minute cost. |
| **HeyGen (LiveAvatar)** | Enterprise digital twins (`Lite` render-only or `Full` mode) | ~10 sandbox credits (2-min cap + watermark) | ~\$0.09–\$1.00+ / min | Strict free caps; best only if paying. |
| **D-ID (Streams / Agents)** | Expressive talking photos + WebRTC streaming | 14-day limited trial | Paid tiers | Time-limited trial only. |
| **Lemon Slice** | Image-to-avatar with **body gestures** (nods, waves) | Free starter credits | Paid per-min | More expressive upper-body motion than head-only APIs. |
| **Beyond Presence / Hedra / Akool** | Interactive corporate avatars & audio-driven video | Small free trial credits | Paid per-min | Good for testing alternative looks. |

---

## 4. Option Group C — Open-Source Self-Hosted Photorealistic Stacks

Zero per-minute SaaS vendor fees; requires a GPU server (runnable on free GPU credits below):

- **MuseTalk** *(Tencent, MIT)*: Fast single-step real-time lip-sync from streaming audio chunks (pair with Azure TTS + **LiveKit Agents** for WebRTC).
- **LivePortrait / Ditto-TalkingHead**: High-realism audio-driven portrait animation (head pose, blinks, facial expressions).
- **SadTalker / Wav2Lip**: Simpler older models (easier setup, lower visual quality).

---

## 5. Free Cloud & Student Credits You Can Register Today

| Platform | Free Credits | Best Use |
|---|---|---|
| **Azure for Students** *(university `.edu.vn` email)* | **\$100** (12 months, **no credit card**) | **Azure Speech Real-Time Avatar** (~200 mins) + Azure TTS/STT + Foundry LLM |
| **Azure Free Account** | **\$200** (30 days, card required) | Azure Speech Avatar (~400 mins) |
| **Google Cloud Free Trial** | **\$300** (90 days, card required) | Self-hosting **MuseTalk / Ditto** on a GPU VM (L4/T4) or Gemini API *(GCP has no built-in talking avatar API)* |
| **GitHub Student Developer Pack** | **\$100 Azure + \$200 DigitalOcean + extras** | Unlocks Azure for Students + hosting credits |
| **Modal** *(serverless GPU)* | **\$30 / month** recurring free credits | Serverless GPU endpoint for testing **MuseTalk** without paying for an idle VM |

---

## 6. Strategic Recommendation (Committee & Cost Alignment)

> **Important Trade-Off**:
> 1. **WS-2 (API Cost Control)**: Azure Speech Avatar costs **\$0.50/min = \$15 per 30-min interview**, while your current 3D VRM costs **\$0/min**.
> 2. **Thesis Title**: Your project title specifies a **"3D Virtual Interviewer"** — fully replacing 3D with 2D video removes the "3D" core and breaks Avatar Studio / Marketplace.

**Recommended Approach**:
1. **Default Mode (`$0/min` 3D VRM — Upgraded)**: Upgrade models (MetaPerson / VRoid / newer corporate Avaturn T2 VRM 1.0) + upgrade `AvatarCanvas` lighting, tone mapping, and camera framing.
2. **Optional Experiment / Benchmark (Free Credits)**: Test **Simli** (50 free mins/mo) or **Azure Speech Avatar** (\$100 Azure for Students) as a quick prototype or optional toggle — gives you real benchmark numbers for the committee (*"Photorealistic cloud avatar costs \$15/interview vs. \$0/interview for our upgraded client-side 3D VRM"*).
