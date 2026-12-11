"""Package the complete static app into an offline HTML and a source ZIP."""
import base64
import json
from pathlib import Path
import re
import zipfile

root=Path(__file__).resolve().parents[1]
dist=root/'dist'
document=(dist/'index.html').read_text()
document=re.sub(r'\s*<script src="[^"]+" defer></script>','',document)
document=re.sub(r'\s*<link rel="manifest"[^>]+>','',document)
document=document.replace('<link rel="stylesheet" href="styles.css">','<style>\n'+(dist/'styles.css').read_text()+'\n</style>')
data={name:json.loads((dist/'data'/f'{name}.json').read_text()) for name in ['vocabulary','writing','reading','listening-drills','listening-exams','listening-audio'] if (dist/'data'/f'{name}.json').exists()}
assets={}
ready_dialogue_audio={key for item in data.get('listening-audio',{}).get('items',{}).values() if item.get('status')=='ready' for key in [item.get('audioKey'),item.get('slowAudioKey')] if key}
def included(path):
    if '.partial.' in path.name:return False
    if '-dialogue-v2' in path.name and str(path.relative_to(dist/'audio')) not in ready_dialogue_audio:return False
    return True
for path in sorted((dist/'audio').rglob('*.mp3')):
    if not included(path):continue
    assets[str(path.relative_to(dist))]='data:audio/mpeg;base64,'+base64.b64encode(path.read_bytes()).decode('ascii')
for folder in ['reading-assets','listening-assets']:
    for path in sorted((dist/folder).glob('*.jpg')):
        assets[str(path.relative_to(dist))]='data:image/jpeg;base64,'+base64.b64encode(path.read_bytes()).decode('ascii')
icon='data:image/svg+xml;base64,'+base64.b64encode((dist/'icon.svg').read_bytes()).decode('ascii')
document=document.replace('href="icon.svg"','href="'+icon+'"')
for filename,mime in [('apple-touch-icon.png','image/png'),('favicon.ico','image/x-icon')]:
    value='data:'+mime+';base64,'+base64.b64encode((dist/filename).read_bytes()).decode('ascii')
    document=document.replace('href="'+filename+'"','href="'+value+'"')
def as_script(text):
    return '<script>\n'+re.sub(r'</script',r'<\\/script',text,flags=re.I)+'\n</script>'
scripts=as_script('window.B1_BUNDLED_DATA='+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';window.B1_BUNDLED_ASSETS='+json.dumps(assets,separators=(',',':'))+';')
scripts+=as_script('window.B1CloudConfig={projectUrl:"",anonKey:""};')
for name in ['cloud-client.js','dictation.js','core.js','study-engine.js','progress-storage.js','study-ui.js','reading-ui.js','app.js']:
    scripts+=as_script((dist/name).read_text())
document=document.replace('</body>',scripts+'\n</body>')
portable=root/'B1每日练习_便携版.html'
portable.write_text(document)
archive=root/'B1每日练习_网站与题库.zip'
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
    for folder in ['dist','scripts']:
        for path in sorted((root/folder).rglob('*')):
            if not path.is_file() or '__pycache__' in path.parts or '.partial.' in path.name:continue
            if folder=='dist' and 'audio' in path.parts and not included(path):continue
            # Use the same audio manifest snapshot as the portable HTML, even
            # when the generator publishes another clip during ZIP creation.
            if path==dist/'data/listening-audio.json':z.writestr(str(path.relative_to(root)),json.dumps(data['listening-audio'],ensure_ascii=False,indent=2));continue
            z.write(path,path.relative_to(root))
    for path in root.glob('*.command'):z.write(path,path.name)
print(f'便携页面：{portable} ({portable.stat().st_size/1024/1024:.1f} MiB)')
print(f'源码与题库：{archive} ({archive.stat().st_size/1024/1024:.1f} MiB)')
