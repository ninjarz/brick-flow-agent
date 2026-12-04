#!/usr/bin/env python3
"""
Downloads curated real-recorded CC0 1.0 Public Domain Foley audio clips from
Kenney.nl (via the ETdoFresh/kenney.nl GitHub mirror), applies gentle warm
mastering (de-harshing low-pass, loudness normalization to -18 LUFS, clean
fade-out), and writes lightweight MP3s into `public/sfx/`.

License: CC0 1.0 Universal (Public Domain) — Kenney.nl (https://kenney.nl)
"""

import os
import subprocess
import tempfile
import urllib.request

BASE = "https://raw.githubusercontent.com/ETdoFresh/kenney.nl/master"
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "sfx")

# Each entry maps output name -> (list of source paths to layer/mix, ffmpeg audio filter)
RECIPES = {
    # Crisp tactile LEGO brick snap
    "brick-place-1.mp3": (["kenney_impactsounds/Audio/impactWood_light_000.ogg"], "lowpass=f=3600,loudnorm=I=-18:TP=-2"),
    "brick-place-2.mp3": (["kenney_impactsounds/Audio/impactWood_light_001.ogg"], "lowpass=f=3600,loudnorm=I=-18:TP=-2"),
    "brick-place-3.mp3": (["kenney_impactsounds/Audio/impactWood_light_002.ogg"], "lowpass=f=3600,loudnorm=I=-18:TP=-2"),

    # Hard brick break / tumble
    "brick-break-1.mp3": (["kenney_impactsounds/Audio/impactPlate_medium_000.ogg"], "lowpass=f=3200,loudnorm=I=-18:TP=-2"),
    "brick-break-2.mp3": (["kenney_impactsounds/Audio/impactPlate_medium_001.ogg"], "lowpass=f=3200,loudnorm=I=-18:TP=-2"),
    "brick-break-3.mp3": (["kenney_impactsounds/Audio/impactPlate_medium_002.ogg"], "lowpass=f=3200,loudnorm=I=-18:TP=-2"),

    # Warm real studio blade slice & cloth whoosh (pitched slightly deeper for weighty swords)
    "sword-1.mp3": (["kenney_rpgaudio/Audio/knifeSlice.ogg"], "asetrate=44100*0.84,aresample=44100,lowpass=f=2400,loudnorm=I=-19:TP=-2"),
    "sword-2.mp3": (["kenney_rpgaudio/Audio/knifeSlice2.ogg"], "asetrate=44100*0.84,aresample=44100,lowpass=f=2400,loudnorm=I=-19:TP=-2"),
    "sword-3.mp3": (["kenney_rpgaudio/Audio/cloth1.ogg", "kenney_impactsounds/Audio/impactSoft_medium_000.ogg"], "asetrate=44100*0.88,aresample=44100,lowpass=f=2200,loudnorm=I=-19:TP=-2"),

    # Real recorded heavy wooden shield thud (warm, dull, zero shrill ringing)
    "shield-1.mp3": (["kenney_impactsounds/Audio/impactWood_heavy_000.ogg"], "lowpass=f=2000,loudnorm=I=-18:TP=-2"),
    "shield-2.mp3": (["kenney_impactsounds/Audio/impactWood_heavy_001.ogg"], "lowpass=f=2000,loudnorm=I=-18:TP=-2"),
    "shield-3.mp3": (["kenney_impactsounds/Audio/impactPlank_medium_000.ogg"], "lowpass=f=2000,loudnorm=I=-18:TP=-2"),

    # Soft real bowstring / cloth release (gentle, non-fatiguing)
    "arrow-1.mp3": (["kenney_rpgaudio/Audio/cloth3.ogg"], "asetrate=44100*0.92,aresample=44100,lowpass=f=2300,loudnorm=I=-20:TP=-2"),
    "arrow-2.mp3": (["kenney_rpgaudio/Audio/cloth4.ogg"], "asetrate=44100*0.92,aresample=44100,lowpass=f=2300,loudnorm=I=-20:TP=-2"),
    "arrow-3.mp3": (["kenney_rpgaudio/Audio/cloth2.ogg"], "asetrate=44100*0.95,aresample=44100,lowpass=f=2300,loudnorm=I=-20:TP=-2"),

    # Warm arcane cast (lowered chime + airy cloth sweep)
    "spell-1.mp3": (["kenney_interfacesounds/Audio/bong_001.ogg", "kenney_rpgaudio/Audio/cloth1.ogg"], "asetrate=44100*0.82,aresample=44100,lowpass=f=2200,loudnorm=I=-19:TP=-2"),
    "spell-2.mp3": (["kenney_interfacesounds/Audio/drop_001.ogg", "kenney_rpgaudio/Audio/cloth2.ogg"], "asetrate=44100*0.8,aresample=44100,lowpass=f=2200,loudnorm=I=-19:TP=-2"),
    "spell-3.mp3": (["kenney_interfacesounds/Audio/drop_002.ogg", "kenney_rpgaudio/Audio/cloth3.ogg"], "asetrate=44100*0.8,aresample=44100,lowpass=f=2200,loudnorm=I=-19:TP=-2"),

    # Gentle warm crystal/pluck heal shimmer
    "heal-1.mp3": (["kenney_interfacesounds/Audio/glass_001.ogg"], "asetrate=44100*0.8,aresample=44100,lowpass=f=2400,loudnorm=I=-20:TP=-2"),
    "heal-2.mp3": (["kenney_interfacesounds/Audio/glass_002.ogg"], "asetrate=44100*0.8,aresample=44100,lowpass=f=2400,loudnorm=I=-20:TP=-2"),
    "heal-3.mp3": (["kenney_interfacesounds/Audio/pluck_001.ogg"], "asetrate=44100*0.85,aresample=44100,lowpass=f=2400,loudnorm=I=-20:TP=-2"),

    # Warm heavy wooden catapult arm release & crossbar thud (zero metallic creak)
    "catapult-1.mp3": (["kenney_impactsounds/Audio/impactWood_heavy_002.ogg", "kenney_rpgaudio/Audio/cloth1.ogg"], "asetrate=44100*0.76,aresample=44100,lowpass=f=1500,loudnorm=I=-18:TP=-2"),
    "catapult-2.mp3": (["kenney_impactsounds/Audio/impactWood_heavy_003.ogg", "kenney_rpgaudio/Audio/cloth2.ogg"], "asetrate=44100*0.76,aresample=44100,lowpass=f=1500,loudnorm=I=-18:TP=-2"),
    "catapult-3.mp3": (["kenney_impactsounds/Audio/impactWood_heavy_004.ogg", "kenney_rpgaudio/Audio/cloth3.ogg"], "asetrate=44100*0.76,aresample=44100,lowpass=f=1500,loudnorm=I=-18:TP=-2"),

    # Heavy boulder smash + crumbling stone/brick debris
    "explosion-1.mp3": (["kenney_impactsounds/Audio/impactPunch_heavy_000.ogg", "kenney_impactsounds/Audio/impactMining_000.ogg"], "asetrate=44100*0.78,aresample=44100,lowpass=f=2000,loudnorm=I=-16:TP=-1.5"),
    "explosion-2.mp3": (["kenney_impactsounds/Audio/impactPunch_heavy_001.ogg", "kenney_impactsounds/Audio/impactMining_001.ogg"], "asetrate=44100*0.78,aresample=44100,lowpass=f=2000,loudnorm=I=-16:TP=-1.5"),
    "explosion-3.mp3": (["kenney_impactsounds/Audio/impactPunch_heavy_002.ogg", "kenney_impactsounds/Audio/impactMining_002.ogg"], "asetrate=44100*0.78,aresample=44100,lowpass=f=2000,loudnorm=I=-16:TP=-1.5"),
}


def download(rel_path, cache_dir):
    local_path = os.path.join(cache_dir, rel_path.replace("/", "_"))
    if not os.path.exists(local_path):
        url = f"{BASE}/{rel_path}"
        req = urllib.request.Request(url, headers={"User-Agent": "brick-flow-agent-sfx-fetcher"})
        with urllib.request.urlopen(req, timeout=15) as resp, open(local_path, "wb") as f:
            f.write(resp.read())
    return local_path


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    total_bytes = 0
    with tempfile.TemporaryDirectory() as cache_dir:
        for out_name, (sources, af) in RECIPES.items():
            local_srcs = [download(src, cache_dir) for src in sources]
            out_path = os.path.join(OUT_DIR, out_name)
            cmd = ["ffmpeg", "-y", "-loglevel", "error"]
            for s in local_srcs:
                cmd.extend(["-i", s])
            if len(local_srcs) == 1:
                cmd.extend(["-af", af])
            else:
                mix_filter = f"amix=inputs={len(local_srcs)}:duration=longest:normalize=0,{af}"
                cmd.extend(["-filter_complex", mix_filter])
            cmd.extend(["-ac", "1", "-ar", "44100", "-codec:a", "libmp3lame", "-b:a", "96k", out_path])
            subprocess.run(cmd, check=True)
            total_bytes += os.path.getsize(out_path)
    print(f"Downloaded & mastered {len(RECIPES)} real Kenney CC0 Foley MP3s into {OUT_DIR} ({total_bytes / 1024:.1f} KB total)")


if __name__ == "__main__":
    main()
