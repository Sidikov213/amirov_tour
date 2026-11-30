import { Config } from '@remotion/cli/config';

// Use the Chromium that ships with this machine's Playwright install (no download needed).
const LOCAL_CHROME = '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
import fs from 'node:fs';
if (fs.existsSync(LOCAL_CHROME)) Config.setBrowserExecutable(LOCAL_CHROME);
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
Config.setConcurrency(3);
