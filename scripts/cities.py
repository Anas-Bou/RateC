"""Build the offline city list from the GeoNames cities5000 and admin1 exports."""
import csv
import gzip
import io
import json
import zipfile
from pathlib import Path
from urllib.request import urlretrieve

root = Path(__file__).resolve().parents[1]
cache = root / "previews"
cache.mkdir(exist_ok=True)
for local, remote in [('cities5000.zip','cities5000.zip'),('admin1.txt','admin1CodesASCII.txt')]:
    if not (cache / local).exists():
        urlretrieve('https://download.geonames.org/export/dump/' + remote, cache / local)

def rows(stream):
    return csv.reader(stream, delimiter='\t', quoting=csv.QUOTE_NONE)

with (cache/'admin1.txt').open(encoding='utf8') as file:
    regions = {row[0]:row[1] for row in rows(file) if len(row)>1}

places = {}
with zipfile.ZipFile(cache/'cities5000.zip') as archive:
    for row in rows(io.TextIOWrapper(archive.open('cities5000.txt'),encoding='utf8')):
        code, feature = row[8], row[7]
        if feature not in ('PPL','PPLC','PPLG') and not feature.startswith('PPLA'):
            continue
        if code=='SG' and feature!='PPLC':
            continue
        region = regions.get(code+'.'+row[10],'')
        name = row[1]
        aliases = [s for s in row[3].split(',') if s and s!=name and len(s)<=40]
        # Include common local spellings while keeping the on-disk gazetteer small.
        aliases = list(dict.fromkeys([row[2]]+aliases))
        places.setdefault(code,[]).append([int(row[0]),name,region,float(row[4]),float(row[5]),int(row[14]),aliases])
for cities in places.values():
    cities.sort(key=lambda c:-c[5])
out=root/'assets'
out.mkdir(exist_ok=True)
data=json.dumps(places,ensure_ascii=False,separators=(',',':')).encode()
(out/'cities.json.gz').write_bytes(gzip.compress(data,mtime=0))
