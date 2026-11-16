import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (process.platform !== 'darwin') throw new Error('This installer is for macOS. Use your system scheduler to run node scripts/local-trial.mjs tick every 15 minutes on other platforms.');
const root = fileURLToPath(new URL('..', import.meta.url));
const directory = path.join(root, '.local-trial');
await mkdir(directory, { recursive: true });
const init = spawnSync(process.execPath, [path.join(root, 'scripts/local-trial.mjs'), 'init'], { cwd: root, stdio: 'inherit' });
if (init.status !== 0) throw new Error('Could not initialise trial');
const label = 'com.dbs.marketing-hub.local-trial';
const plist = path.join(homedir(), 'Library/LaunchAgents', label + '.plist');
const xml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
await mkdir(path.dirname(plist), { recursive: true });
await writeFile(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(path.join(root, 'scripts/local-trial.mjs'))}</string><string>tick</string></array>
<key>WorkingDirectory</key><string>${xml(root)}</string>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>900</integer>
<key>StandardOutPath</key><string>${xml(path.join(directory, 'scheduler.log'))}</string>
<key>StandardErrorPath</key><string>${xml(path.join(directory, 'scheduler-error.log'))}</string>
</dict></plist>`, { mode: 0o600 });
const domain = `gui/${process.getuid()}`;
spawnSync('launchctl', ['bootout', domain, plist], { stdio: 'ignore' });
const loaded = spawnSync('launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
if (loaded.status !== 0) throw new Error(loaded.stderr || 'Could not start local trial scheduler');
console.log('Local trial scheduler installed. Checks every 15 minutes while signed in.');
console.log(`Stop it with: launchctl bootout ${domain} ${plist}`);
