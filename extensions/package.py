# Run with Python 3.10+ to prepare downloads for this LMS installation.
import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
DEST = HERE.parent / 'backend' / 'extension_packages'

def package(folder, name, version):
    manifest = json.loads((folder / 'manifest.json').read_text(encoding='utf-8-sig'))
    if manifest.get('version') != version or manifest.get('manifest_version') != 3:
        raise ValueError('Unexpected extension version')
    dubbing = name == 'youtube-dubbing-4.8.1'
    if dubbing:
        if manifest.get('action', {}).get('default_popup') != 'popup.html':
            raise ValueError('Unexpected Dubbing popup')
        manifest['content_scripts'].append({
            'matches': ['http://localhost/*', 'http://127.0.0.1/*'],
            'js': ['dubbing-lms.js'], 'run_at': 'document_start',
        })
        manifest['content_scripts'].append({
            'matches': ['https://www.youtube.com/embed/*','https://www.youtube-nocookie.com/embed/*'],
            'js': ['dubbing-embed.js', 'smarttutor-captions.js'], 'all_frames': True,
        })
    DEST.mkdir(exist_ok=True)
    target = DEST / (name + '.zip')
    pending = target.with_suffix('.tmp')
    with ZipFile(pending, 'w', ZIP_DEFLATED) as archive:
        for file in sorted(folder.rglob('*')):
            relative = file.relative_to(folder)
            if relative.parts[0] == '_metadata' or file.is_dir():
                continue
            if not file.resolve().is_relative_to(folder.resolve()):
                raise ValueError('File outside extension folder')
            if dubbing and relative.as_posix() == 'manifest.json':
                archive.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False).encode('utf-8'))
            elif dubbing and relative.as_posix() == 'content-scripts/content.js':
                # Scope the vendor's existing silent translation mode to this
                # isolated iframe. Do not change the user's saved popup settings.
                source = file.read_bytes()
                mode = b'current(){return Bn.resolve(me.playbackMode)}'
                if source.count(mode) != 1 or b'id:"subtitleOnly",requires:{translation:!0,tts:!1' not in source:
                    raise ValueError("Unsupported Dubbing playback mode")
                source = source.replace(mode, b'current(){return Bn.resolve(globalThis.smartTutorSubtitleOnly?"subtitleOnly":me.playbackMode)}')
                archive.writestr(relative.as_posix(), source + b'\n;globalThis.smartTutorSupportsSubtitles=true;\n')
            else:
                archive.write(file, relative.as_posix())
        if dubbing:
            archive.write(HERE / 'dubbing-lms.js', 'dubbing-lms.js')
            archive.write(HERE / 'dubbing-embed.js', 'dubbing-embed.js')
            archive.write(HERE / 'smart-tutor-frame' / 'captions.js', 'smarttutor-captions.js')
    with ZipFile(pending) as check:
        if 'manifest.json' not in check.namelist() or check.testzip():
            raise ValueError('Invalid archive')
    pending.replace(target)
    print(target.name, target.stat().st_size)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--screenshot', type=Path, help='Local Screenshot YouTube Video 0.7.69.0 directory')
    parser.add_argument('--dubbing', type=Path, help='Local YouTube Dubbing 4.8.1 directory')
    args = parser.parse_args()
    if args.screenshot:
        # Use only the original snapshot routine. No all-sites permission, analytics
        # or third-party network/background code is needed for frame capture.
        src = (args.screenshot / 'content_script.js').read_text(encoding='utf-8')
        code = re.search(r'const snapshot = \(\(video, callback\) => \{.*?\n\}\);', src, re.S)
        if not code or 'context.drawImage(video' not in code[0]:
            raise ValueError('Missing Screenshot YouTube Video snapshot routine')
        (HERE / 'smart-tutor-frame' / 'snapshot.js').write_text(
            '// Adapted from Screenshot YouTube Video 0.7.69.0, src/utils/dom/snapshot.js\n'
            + code[0].replace('const w = video.videoWidth;', 'const scale = Math.min(1, 1280/video.videoWidth, 960/video.videoHeight);\n  const w = Math.round(video.videoWidth * scale);')
            .replace('const h = video.videoHeight;', 'const h = Math.round(video.videoHeight * scale);')
            .replace('canvas.width = video.videoWidth;', 'canvas.width = w;')
            .replace('canvas.height = video.videoHeight;', 'canvas.height = h;')
            .replace('"image/jpeg", 1.0', '"image/jpeg", 0.86') + '\n', encoding='utf-8')
    package(HERE / 'smart-tutor-frame', 'smart-tutor-frame', '1.3.1')
    if args.dubbing:
        package(args.dubbing, 'youtube-dubbing-4.8.1', '4.8.1')
