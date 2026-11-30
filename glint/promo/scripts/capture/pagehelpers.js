// Evaluated in the Glint page: installs window.__promo helpers.
(async () => {
  const exporter = await import('/src/core/export/exporter.ts');
  const db = await import('/src/storage/db.ts');
  const bgs = await import('/src/core/render/backgrounds.ts');
  const scene = await import('/src/ui/screens/home/demo/scene.ts');
  const vt = await (await fetch('/src/core/export/video.ts')).text();
  const mbUrl = (vt.match(/"(\/node_modules\/\.vite\/deps\/mediabunny\.js[^"]*)"/) || [])[1];
  const mb = await import(mbUrl);

  const b64 = async (blob) => {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
    return btoa(s);
  };

  /** Presenter avatar (the landing hero's drawAvatar) rendered at `scale`× into a square canvas. */
  function avatarCanvas(scale) {
    const S = scene.AVATAR_SIZE * scale;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    const orig = ctx.setTransform.bind(ctx);
    ctx.setTransform = (a, b, cc, d, e, f) => (typeof a === 'object' ? orig(a) : orig(a * scale, b * scale, cc * scale, d * scale, e * scale, f * scale));
    return { c, ctx, draw: (t) => { scene.drawAvatar(ctx, t); } };
  }

  /** Encode a webcam clip of the avatar (H.264 MP4) with mediabunny, like a real recorded webcam track. */
  async function makeWebcam(seconds = 16, fps = 30, scale = 2) {
    const { c, draw } = avatarCanvas(scale);
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    const src = new mb.CanvasSource(c, { codec: 'avc', bitrate: 4e6, keyFrameInterval: 1 });
    output.addVideoTrack(src, { frameRate: fps });
    await output.start();
    const n = Math.round(seconds * fps);
    for (let i = 0; i < n; i++) {
      draw(i / fps);
      await src.add(i / fps, 1 / fps);
    }
    await output.finalize();
    const blob = new Blob([output.target.buffer], { type: 'video/mp4' });
    const ref = { id: 'm_promo_webcam', kind: 'video', mimeType: 'video/mp4', width: c.width, height: c.height, duration: seconds, hasAudio: false, size: blob.size, fps };
    return { blob, ref };
  }

  async function loadProject(id) {
    const p = await db.getProject(id);
    const screen = await db.getMedia(p.screen.id);
    return { project: p, media: { screen, webcam: null, assets: {} } };
  }

  const preset = (id) => JSON.parse(JSON.stringify(bgs.getPreset(id).background));

  window.__promo = { exporter, db, bgs, scene, mb, b64, avatarCanvas, makeWebcam, loadProject, preset };
  return mbUrl;
})();
