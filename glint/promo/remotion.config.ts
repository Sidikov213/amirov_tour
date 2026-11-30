import { Config } from '@remotion/cli/config';

// Use the Chromium that ships with this machine's Playwright install (no download needed).
const LOCAL_CHROME = '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
import fs from 'node:fs';
if (fs.existsSync(LOCAL_CHROME)) Config.setBrowserExecutable(LOCAL_CHROME);
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(95);
Config.setConcurrency(3);
// Delivery encode: limited-range yuv420p tagged BT.709 (players and platform re-encoders read it correctly),
// CRF 16 so the flat graphite fields and the footage gradients (slate/dune presets) do not band; slower x264 preset for the same reason.
Config.setPixelFormat('yuv420p');
Config.setColorSpace('bt709');
Config.setCrf(16);
Config.setX264Preset('slow');
