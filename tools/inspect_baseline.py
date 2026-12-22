#!/usr/bin/env python3
"""Read Soldier Bob's Unity 4.3 serialized v9 data; regenerate baseline references.

Python 3.10+, ffprobe, and tar with RAR-reading support are required. No Unity, third-party Python packages, or
network access is needed. This is intentionally a project-specific reader, not a
general Unity importer. Unsupported formats or partially decoded objects fail.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import html
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
import zipfile

PRIMITIVES = {
    'int': 'i', 'unsigned int': 'I', 'SInt32': 'i', 'UInt32': 'I',
    'SInt16': 'h', 'UInt16': 'H', 'short': 'h', 'unsigned short': 'H',
    'SInt64': 'q', 'UInt64': 'Q', 'long long': 'q', 'unsigned long long': 'Q',
    'float': 'f', 'double': 'd', 'bool': '?', 'UInt8': 'B', 'SInt8': 'b', 'char': 'b',
}
SERIALIZED = {'.unity', '.prefab', '.controller', '.anim', '.physicsMaterial2D', '.guiskin'}
CACHE_TYPES = {'TextureImporter', 'Sprite', 'AudioImporter', 'TrueTypeFontImporter', 'MonoImporter', 'MonoScript'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


class Reader:
    def __init__(self, data, position=0, limit=None):
        self.data, self.position = data, position
        self.limit = len(data) if limit is None else limit

    def take(self, size):
        require(size >= 0 and self.position + size <= self.limit, f'Out of bounds at {self.position}: {size}')
        result = self.data[self.position:self.position + size]
        self.position += size
        return result

    def unpack(self, fmt):
        values = struct.unpack('<' + fmt, self.take(struct.calcsize('<' + fmt)))
        return values[0] if len(values) == 1 else values

    def text(self):
        end = self.data.find(b'\0', self.position, self.limit)
        require(end >= 0, 'Unterminated string')
        return self.take(end - self.position + 1)[:-1].decode('utf-8')

    def align(self):
        self.take((-self.position) % 4)

    def count(self):
        count = self.unpack('i')
        require(0 <= count <= 2_000_000, f'Invalid array count: {count}')
        return count

    def tree(self, depth=0):
        require(depth < 100, 'Type tree recursion limit')
        kind, name = self.text(), self.text()
        size, index, flags, version, meta, count = self.unpack('6i')
        require(0 <= count <= 10000, f'Invalid type-tree count: {count}')
        return {'type': kind, 'name': name, 'size': size, 'flags': flags,
                'meta': meta, 'children': [self.tree(depth + 1) for _ in range(count)]}

    def value(self, node):
        kind, children = node['type'], node['children']
        if kind == 'string':
            value = self.take(self.count()).decode('utf-8')
            self.align()
        elif kind == 'Array':
            require(len(children) == 2, 'Unexpected array schema')
            value = [self.value(children[1]) for _ in range(self.count())]
        elif children:
            require(len({c['name'] for c in children}) == len(children), 'Duplicate structure field')
            value = {c['name']: self.value(c) for c in children}
        elif kind in PRIMITIVES:
            value = self.unpack(PRIMITIVES[kind])
        else:
            require(node['size'] >= 0, f'Unsupported variable-size leaf: {kind}')
            value = {'raw_hex': self.take(node['size']).hex(), 'unity_type': kind}
        if node['meta'] & 0x4000:
            self.align()
        return value


def serialized(data, source, select_types=None):
    require(len(data) >= 20, f'{source}: short file')
    metadata_size, file_size, version, data_offset = struct.unpack_from('>4I', data)
    require(version == 9, f'{source}: unsupported serialized version {version}')
    require(file_size <= len(data) and (file_size == len(data) or select_types is not None), f'{source}: file size mismatch')
    require(data[16] == 0, f'{source}: unsupported endianness')
    require(20 <= data_offset <= file_size and metadata_size <= data_offset, 'Invalid metadata bounds')
    reader = Reader(data, 20, data_offset)
    unity_version, platform = reader.text(), reader.unpack('i')
    trees = {}
    for _ in range(reader.count()):
        type_id = reader.unpack('i')
        require(type_id not in trees, 'Duplicate type ID')
        trees[type_id] = reader.tree()
    require(reader.unpack('i') == 0, 'Unsupported large path IDs')
    table = [reader.unpack('iIIihh') for _ in range(reader.count())]
    require(len({row[0] for row in table}) == len(table), 'Duplicate object ID')
    externals = []
    for i in range(reader.count()):
        asset_path = reader.text()
        guid = reader.unpack('4I')
        kind, path = reader.unpack('i'), reader.text()
        externals.append({'file_id': i + 1, 'guid_words': list(guid),
                          'guid': guid_name(guid), 'type': kind,
                          'asset_path': asset_path, 'builtin_path': path})
    # Serialized v9 has a final user-information C string, included in metadata.
    user_information = reader.text()
    require(reader.position == metadata_size + 20, f'{source}: metadata boundary mismatch {reader.position} vs {metadata_size + 20}')
    records, skipped, spans = [], [], []
    for path_id, start, length, type_id, class_id, destroyed in table:
        require(type_id in trees, f'Unknown type {type_id}')
        begin, end = data_offset + start, data_offset + start + length
        require(data_offset <= begin <= end <= file_size, 'Object outside file')
        spans.append((begin, end))
        kind = trees[type_id]['type']
        if select_types is not None and kind not in select_types:
            skipped.append({'id': path_id, 'type': kind, 'byte_length': length})
            continue
        obj_reader = Reader(data, begin, end)
        try:
            value = obj_reader.value(trees[type_id])
            require(obj_reader.position == end, f'Consumed {obj_reader.position - begin}/{length} bytes')
        except (ValueError, UnicodeDecodeError, struct.error) as error:
            raise ValueError(f'{source}: object {path_id} ({kind}): {error}') from error
        records.append({'id': path_id, 'class_id': class_id, 'type': kind,
                        'byte_length': length, 'data': value})
    spans.sort()
    require(all(a[1] <= b[0] for a, b in zip(spans, spans[1:])), 'Overlapping objects')
    return {'source': source, 'unity_version': unity_version, 'serialized_version': version,
            'platform': platform, 'sha256': hashlib.sha256(data).hexdigest(),
            'object_count': len(table), 'trailing_cache_bytes': len(data) - file_size, 'externals': externals, 'objects': records,
            'skipped_payloads': skipped, 'user_information': user_information}


def guid_name(words):
    # Unity's textual GUID reverses the hexadecimal nibbles of each serialized uint.
    return ''.join(f'{word:08x}'[::-1] for word in words)


def array(value):
    return value.get('Array', [])


def pointers(value, path=''):
    if isinstance(value, dict):
        if set(value) == {'m_FileID', 'm_PathID'}:
            if value['m_PathID']:
                yield path, value
        else:
            for key, child in value.items():
                yield from pointers(child, f'{path}.{key}' if path else key)
    elif isinstance(value, list):
        for i, child in enumerate(value):
            yield from pointers(child, f'{path}[{i}]')


def annotate(doc, guid_paths):
    for external in doc['externals']:
        external['source_path'] = guid_paths.get(external['guid'])
    refs = {e['file_id']: e for e in doc['externals']}
    ids = {r['id'] for r in doc['objects']}
    ids.update(r['id'] for r in doc['skipped_payloads'])
    for record in doc['objects']:
        record['references'] = []
        for field, pointer in pointers(record['data']):
            file_id, target_id = pointer['m_FileID'], pointer['m_PathID']
            if file_id == 0:
                require(target_id in ids, f"{doc['source']}:{record['id']} dangling local pointer {target_id}")
                target = doc['source']
            else:
                require(file_id in refs, f'{doc["source"]}: unknown external {file_id}')
                ref = refs[file_id]
                target = ref['source_path'] or ref['builtin_path'] or f"unresolved-guid:{ref['guid']}"
            record['references'].append({'field': field, 'source': target, 'object_id': target_id})
        if record['type'] == 'MonoBehaviour':
            record['script_path'] = next((r['source'] for r in record['references'] if r['field'] == 'm_Script'), None)
    return doc


def identity():
    return [[float(i == j) for j in range(4)] for i in range(4)]


def multiply(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def local_matrix(data):
    p, q, scale = data['m_LocalPosition'], data['m_LocalRotation'], data['m_LocalScale']
    x, y, z, w = (q[k] for k in ('x', 'y', 'z', 'w'))
    norm = math.sqrt(x*x + y*y + z*z + w*w)
    require(norm > 0, 'Invalid quaternion')
    x, y, z, w = (v / norm for v in (x, y, z, w))
    rotation = [[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]]
    result = identity()
    for i, axis in enumerate(('x', 'y', 'z')):
        result[i][3] = p[axis]
        for j, scale_axis in enumerate(('x', 'y', 'z')):
            result[i][j] = rotation[i][j] * scale[scale_axis]
    return result


def point(matrix, x, y, z=0):
    return [sum(matrix[i][j] * [x, y, z, 1][j] for j in range(4)) for i in range(3)]


def geometry(doc):
    objects = {r['id']: r for r in doc['objects']}
    games = {k: v for k, v in objects.items() if v['type'] == 'GameObject'}
    transforms = {k: v for k, v in objects.items() if v['type'] == 'Transform'}
    game_transforms = {r['data']['m_GameObject']['m_PathID']: k for k, r in transforms.items()}
    cache = {}

    def world(path_id, trail=()):
        require(path_id not in trail, 'Transform hierarchy cycle')
        if path_id in cache:
            return cache[path_id]
        r = transforms[path_id]
        d = r['data']
        parent = d['m_Father']['m_PathID']
        game = games[d['m_GameObject']['m_PathID']]['data']
        active, matrix = bool(game['m_IsActive']), local_matrix(d)
        if parent:
            require(parent in transforms, 'Missing parent transform')
            parent_matrix, parent_active = world(parent, trail + (path_id,))
            matrix, active = multiply(parent_matrix, matrix), active and parent_active
        cache[path_id] = matrix, active
        return cache[path_id]

    entities = []
    for gid, game in games.items():
        require(gid in game_transforms, f'Missing transform for {gid}')
        tid = game_transforms[gid]
        matrix, active = world(tid)
        components = [r for r in objects.values() if r['data'].get('m_GameObject', {}).get('m_PathID') == gid]
        entity = {'id': gid, 'name': game['data']['m_Name'], 'tag': game['data']['m_TagString'],
                  'layer': game['data']['m_Layer'], 'transform_id': tid,
                  'parent_transform_id': transforms[tid]['data']['m_Father']['m_PathID'],
                  'active_in_hierarchy': active, 'world_position': point(matrix, 0, 0),
                  'world_matrix': matrix, 'components': []}
        for record in components:
            d = record['data']
            component = {'id': record['id'], 'type': record['type'],
                         'enabled': bool(d.get('m_Enabled', True))}
            if 'script_path' in record:
                component['script_path'] = record['script_path']
            if record['type'] == 'BoxCollider2D':
                cx, cy = d['m_Center']['x'], d['m_Center']['y']
                hx, hy = d['m_Size']['x']/2, d['m_Size']['y']/2
                component['world_polygon'] = [point(matrix, cx+x, cy+y) for x,y in [(-hx,-hy),(hx,-hy),(hx,hy),(-hx,hy)]]
            elif record['type'] == 'PolygonCollider2D':
                component['world_paths'] = [[point(matrix, v['x'], v['y']) for v in array(path)]
                                            for path in array(d['m_Poly']['m_Paths'])]
            entity['components'].append(component)
        entities.append(entity)
    doc['entities'] = entities


def audio_metadata(path):
    command = ['ffprobe', '-v', 'error', '-show_entries',
               'format=duration:stream=codec_name,sample_rate,channels', '-of', 'json', str(path)]
    try:
        output = json.loads(subprocess.check_output(command, text=True))
    except FileNotFoundError as error:
        raise ValueError('ffprobe is required to reproduce audio metadata') from error
    return {'duration_seconds': float(output['format']['duration']), 'streams': output.get('streams', [])}


def clean(value):
    if isinstance(value, float) and not math.isfinite(value):
        return {'non_finite_float': repr(value)}
    if isinstance(value, dict):
        return {k: clean(v) for k,v in value.items()}
    if isinstance(value, list):
        return [clean(v) for v in value]
    return value


def json_bytes(value):
    return (json.dumps(clean(value), indent=2, ensure_ascii=False, allow_nan=False) + '\n').encode()


def capture(root):
    baseline = root / 'baseline'
    manifest = {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                for p in sorted(baseline.rglob('*')) if p.is_file()}
    mapper_path = 'baseline/Library/guidmapper'
    mapper = serialized((root/mapper_path).read_bytes(), mapper_path)
    pairs = array(mapper['objects'][0]['data']['guidToPath'])
    guid_paths = {guid_name([p['first'][f'data[{i}]'] for i in range(4)]): 'baseline/' + p['second'] for p in pairs}
    paths_guid = {v:k for k,v in guid_paths.items()}
    docs = {}
    source_paths = [p for p in sorted((baseline/'Assets').rglob('*'))
                    if p.suffix in SERIALIZED and 'Standard Assets (Mobile)' not in p.parts]
    source_paths += sorted((baseline/'ProjectSettings').glob('*.asset'))
    for path in source_paths:
        key = path.relative_to(root).as_posix()
        docs[key] = annotate(serialized(path.read_bytes(), key), guid_paths)
        if path.suffix in {'.unity', '.prefab'}:
            geometry(docs[key])
    usage = {}
    for source, doc in docs.items():
        for record in doc['objects']:
            for ref in record['references']:
                usage.setdefault(ref['source'], []).append({'source': source, 'object_id': record['id'],
                                                            'field': ref['field'], 'target_id': ref['object_id']})
    build_settings = docs['baseline/ProjectSettings/EditorBuildSettings.asset']['objects'][0]['data']
    build_scenes = [s for s in array(build_settings['m_Scenes']) if s['enabled']]
    reachable, queue = set(), ['baseline/' + s['path'] for s in build_scenes]
    while queue:
        source = queue.pop()
        if source in reachable:
            continue
        reachable.add(source)
        if source in docs:
            queue += [r['source'] for obj in docs[source]['objects'] for r in obj['references'] if r['source'].startswith('baseline/Assets/')]
    assets = []
    for path in sorted((baseline/'Assets').rglob('*')):
        if not path.is_file():
            continue
        key = path.relative_to(root).as_posix()
        item = {'path': key, 'bytes': path.stat().st_size, 'sha256': manifest[key],
                'guid': paths_guid.get(key), 'category': path.suffix.lstrip('.'),
                'standard_mobile_asset': 'Standard Assets (Mobile)' in path.parts,
                'reachable_from_build_scene_references': key in reachable,
                'referenced_by': usage.get(key, [])}
        if path.suffix == '.png':
            header = path.read_bytes()[:26]
            require(header[:8] == b'\x89PNG\r\n\x1a\n', 'Invalid PNG')
            width,height = struct.unpack_from('>II',header,16)
            item['image'] = {'width':width,'height':height,'bit_depth':header[24],'color_type':header[25]}
        elif path.suffix in {'.wav', '.mp3'}:
            item['audio'] = audio_metadata(path)
        if key in paths_guid and path.suffix in {'.png', '.wav', '.mp3', '.ttf', '.js'}:
            guid = paths_guid[key]
            cache_path = f'baseline/Library/metadata/{guid[:2]}/{guid}'
            if (root/cache_path).exists():
                cache_doc = annotate(serialized((root/cache_path).read_bytes(), cache_path, CACHE_TYPES), guid_paths)
                item['import_cache'] = {'source':cache_path,'sha256':manifest[cache_path],
                                        'unity_version':cache_doc['unity_version'],
                                        'objects':cache_doc['objects'],
                                        'skipped_payloads':cache_doc['skipped_payloads'],
                                        'trailing_cache_bytes':cache_doc['trailing_cache_bytes']}
                frames=[]
                importer=next((r['data'] for r in cache_doc['objects'] if r['type']=='TextureImporter'),None)
                original_rects={r['m_Name']:r['m_Rect'] for r in array(importer['m_SpriteSheet']['m_Sprites'])} if importer else {}
                if importer and path.suffix=='.png':
                    info=importer['m_Output']['sourceTextureInformation']
                    require((info['width'],info['height'])==(width,height),f'{key}: cache/source dimensions disagree')
                for rec in cache_doc['objects']:
                    if rec['type'] != 'Sprite':
                        continue
                    d=rec['data']
                    if importer['m_SpriteMode']==1:
                        rect={'x':0.0,'y':0.0,'width':float(width),'height':float(height)}
                        rect_evidence='TextureImporter single-sprite mode and source PNG dimensions'
                    else:
                        require(d['m_Name'] in original_rects,f'{key}: missing original sprite rectangle')
                        rect=original_rects[d['m_Name']]
                        rect_evidence='TextureImporter.m_SpriteSheet.m_Sprites entry matched by name'
                    top_rect={**rect,'y':height-rect['y']-rect['height']}
                    require(rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+0.001 and rect['y']+rect['height']<=height+0.001, f'{key}: sprite outside PNG')
                    frames.append({'id':rec['id'],'name':d['m_Name'],
                                   'imported_rect_bottom_left':d['m_Rect'],
                                   'source_rect_bottom_left':rect,'source_rect_top_left':top_rect,
                                   'source_rect_evidence':rect_evidence,
                                   'imported_pixels_per_unit':d['m_PixelsToUnits'],
                                   'source_pixels_per_unit':importer['m_SpritePixelsToUnits'],'offset':d['m_Offset']})
                if path.suffix == '.png':
                    item['sprites']=frames
        assets.append(item)
    target_ids={path:{r['id'] for r in doc['objects']} for path,doc in docs.items()}
    for item in assets:
        cache=item.get('import_cache')
        if cache:
            target_ids[item['path']]={r['id'] for r in cache['objects']+cache['skipped_payloads']}
    checked_refs=0
    unresolved_refs=[]
    for doc in docs.values():
        for record in doc['objects']:
            for ref in record['references']:
                if ref['source'] in target_ids:
                    require(ref['object_id'] in target_ids[ref['source']],f"Missing target: {doc['source']}:{record['id']} -> {ref}")
                    checked_refs+=1
                elif ref['source'].startswith('unresolved-guid:'):
                    unresolved_refs.append({'source':doc['source'],'object_id':record['id'],**ref})
    require(not unresolved_refs,f'Unresolved asset GUID references: {unresolved_refs}')
    anims = []
    for source, doc in docs.items():
        if source.endswith(('.anim', '.controller')):
            anims.append(doc)
    zip_path=baseline/'bob.apk'
    with zipfile.ZipFile(zip_path) as apk:
        entries=apk.namelist()
        apk_dll=hashlib.sha256(apk.read('assets/bin/Data/Managed/Assembly-UnityScript.dll')).hexdigest()
    rar_entries=subprocess.check_output(['tar','-tf',str(baseline/'built.rar')],text=True).splitlines()
    rar_dll=subprocess.check_output(['tar','-xOf',str(baseline/'built.rar'),'bob_Data/Managed/Assembly-UnityScript.dll'])
    cached_dll=manifest['baseline/Library/ScriptAssemblies/Assembly-UnityScript.dll']
    def level_names(entries):
        return [name for name in entries if name.rsplit('/',1)[-1].startswith('level') and name.rsplit('/',1)[-1][5:].isdigit()]
    build_info={
        'source_scene_count':len(build_scenes),
        'apk':{'source':'baseline/bob.apk','sha256':manifest['baseline/bob.apk'],
               'levels':level_names(entries),'assembly_sha256':apk_dll,'matches_cached_assembly':apk_dll==cached_dll},
        'windows':{'source':'baseline/built.rar','sha256':manifest['baseline/built.rar'],
                   'entries':rar_entries,'levels':level_names(rar_entries),
                   'assembly_sha256':hashlib.sha256(rar_dll).hexdigest(),
                   'matches_cached_assembly':hashlib.sha256(rar_dll).hexdigest()==cached_dll},
        'runtime_validation':'Not performed; package contents inspected only. The cached assembly is evidence, not proof of a fresh source build.'}
    scene={'schema_version':1,'evidence':'Verified from project data; not runtime observation',
           'coordinates':'Original Unity units, +x right, +y up; matrices are row-major and act on column vectors.',
           'source_manifest':manifest,'build_settings':build_scenes,'packaged_builds':build_info,
           'validated_object_references':checked_refs,'unresolved_guid_references':unresolved_refs,
           'serialized_files':list(docs.values())}
    inventory={'schema_version':1,'reachability_note':'Reference-graph reachability includes disabled components and prefab-parent links; it is not proof of runtime execution.',
               'sprite_rect_note':'Imported Sprite rectangles may be downscaled by Unity. Source-PNG rectangles come from TextureImporter slicing (or single-sprite mode), with both bottom-left and top-left coordinates.',
               'cached_payload_note':'Texture/mesh/audio payloads and AssetMetaData are deliberately not decoded; selected importers and Sprite objects are byte-boundary checked.',
               'assets':assets,'animation_files':anims}
    outputs={'docs/baseline/scene.json':json_bytes(scene),'docs/baseline/assets.json':json_bytes(inventory)}
    outputs.update(reference_svg(root,scene,inventory))
    # Verify the capture itself has not changed any original file.
    after={p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(baseline.rglob('*')) if p.is_file()}
    require(manifest==after,'Baseline changed during extraction')
    return outputs, scene, inventory


def reference_svg(root, scene, inventory):
    doc=next(d for d in scene['serialized_files'] if d['source']=='baseline/Assets/1level.unity')
    entities=doc['entities'];objects={r['id']:r for r in doc['objects']}
    # Original coordinates are mapped uniformly to an expanded arena diagram.
    x0,y0,scale=60,85,17
    sx=lambda x:x0+(x+20)*scale
    sy=lambda y:y0+(18-y)*scale
    esc=html.escape
    parts=['<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="850" viewBox="0 0 1240 850">',
           '<rect width="1240" height="850" fill="#101820"/>',
           '<style>text{font-family:Arial,sans-serif;fill:#edf3f7;font-size:13px}.small{font-size:11px;fill:#aebdca}.label{font-weight:bold;font-size:13px}</style>',
           '<text x="38" y="35" style="font-size:24px;font-weight:bold">Soldier Bob — saved arena geometry</text>',
           '<text x="38" y="60" class="small">STATIC RECONSTRUCTION · Unity coordinates · collision outlines, not a screenshot or final browser layout</text>']
    parts += ['<defs><clipPath id="chart"><rect x="0" y="85" width="1238" height="625"/></clipPath></defs>', '<g clip-path="url(#chart)">']
    for x in range(-20,51,5):
        parts += [f'<path d="M {sx(x):.2f} {sy(18):.2f} V {sy(-17):.2f}" stroke="#273745"/>',f'<text x="{sx(x):.2f}" y="{sy(-17)+20:.2f}" class="small">{x}</text>']
    for y in range(-15,19,5):
        parts += [f'<path d="M {sx(-20):.2f} {sy(y):.2f} H {sx(49):.2f}" stroke="#273745"/>',f'<text x="24" y="{sy(y)+4:.2f}" class="small">{y}</text>']
    for e in entities:
        if not e['active_in_hierarchy']:
            continue
        for component in e['components']:
            if not component['enabled'] or component['type'] not in {'BoxCollider2D','PolygonCollider2D'}:
                continue
            d=objects[component['id']]['data']
            paths=component.get('world_paths',[component['world_polygon']] if 'world_polygon'in component else [])
            color='#a9835a' if e['name']=='ground' or e['name']=='Shore' else '#6b8394'
            if e['name']in ['Character','helm']:color='#a5c66f'
            if e['name']in ['enemy','hat']:color='#e77d7b'
            for polygon in paths:
                points=' '.join(f'{sx(p[0]):.2f},{sy(p[1]):.2f}' for p in polygon)
                dash=' stroke-dasharray="3 3"' if d.get('m_IsTrigger') else ''
                parts.append(f'<polygon points="{points}" fill="{color}" fill-opacity="0.16" stroke="{color}"{dash}/>')
    camera=next(e for e in entities if e['name']=='Main Camera')
    cam=next(objects[c['id']]['data'] for c in camera['components'] if c['type']=='Camera')
    cx,cy,_=camera['world_position'];half_height=cam['orthographic size'];half_width=half_height*16/9
    parts += [f'<rect x="{sx(cx-half_width):.2f}" y="{sy(cy+half_height):.2f}" width="{2*half_width*scale:.2f}" height="{2*half_height*scale:.2f}" fill="none" stroke="#69cde4" stroke-dasharray="7 5"/>',
              f'<text x="{sx(cx-half_width)+8:.2f}" y="{sy(cy+half_height)+20:.2f}" class="small">Camera: center (15.322, 2.532), half-height 14 · 16:9 illustration</text>']
    annotations=[('spawnPointLeft',-18.86,14.5),('spawnPointRight',29,14.5),('Character',-2,-4.2),('enemy',29,-4.2)]
    for name,lx,ly in annotations:
        e=next(e for e in entities if e['name']==name);x,y,_=e['world_position']
        parts += [f'<circle cx="{sx(x):.2f}" cy="{sy(y):.2f}" r="4" fill="#f2cf72"/>',
                  f'<path d="M {sx(x):.2f} {sy(y):.2f} L {sx(lx):.2f} {sy(ly)+5:.2f}" stroke="#b6c8d6"/>',
                  f'<text x="{sx(lx):.2f}" y="{sy(ly):.2f}" class="label">{esc(name)} ({x:.2f}, {y:.2f})</text>']
    for e in [e for e in entities if e['name']=='shuter']:
        x,y,_=e['world_position']
        parts += [f'<circle cx="{sx(x):.2f}" cy="{sy(y):.2f}" r="4" fill="#f2cf72"/>',
                  f'<text x="{sx(x)-60:.2f}" y="{sy(y)-18:.2f}" class="label">Artillery ({x:.2f}, {y:.2f})</text>']
    parts += [f'<path d="M {sx(-20):.2f} {sy(-10):.2f} H {sx(49):.2f}" stroke="#f2cf72" stroke-dasharray="4 5"/>',
              f'<text x="{sx(10):.2f}" y="{sy(-10)-8:.2f}" class="label">Player death threshold: y &lt; -10</text>',
              '</g>',
              '<text x="38" y="775">Solid outlines: collision surfaces · dotted outlines: triggers · cyan: illustrative viewport · yellow: reference points</text>',
              '<text x="38" y="802" class="small">The saved camera has no enforced aspect ratio. 16:9 is an annotation assumption; viewport width changes with aspect.</text>',
              '<text x="38" y="824" class="small">Water sprites are decorative. Falling below the player threshold invokes death; the gap is defined by the shore geometry.</text>','</svg>']
    # Embed original files unchanged to make an inspectable, self-contained sprite reference.
    selected=['character/character.png','enemies/gumbo/enemy.png','enemies/plane/plane.png','environment/rocket.png','environment/explosion.png','environment/turret.png']
    sheet=['<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="890" viewBox="0 0 1240 890">','<rect width="1240" height="890" fill="#171d26"/>','<style>text{font:15px Arial,sans-serif;fill:#eef3f8}image{image-rendering:pixelated}</style>','<text x="32" y="35" style="font-size:24px;font-weight:bold">Original sprite references</text>','<text x="32" y="60">Unmodified source PNGs embedded at display scale · slicing and timing are in assets.json</text>']
    for i,rel in enumerate(selected):
        path=root/'baseline/Assets/Visual'/rel
        item=next(a for a in inventory['assets'] if a['path']==path.relative_to(root).as_posix())
        w,h=item['image']['width'],item['image']['height'];factor=min(1120/w,100/h)
        y=105+i*126
        sheet += [f'<text x="32" y="{y}">{esc(rel)} · {w} × {h} · {len(item.get("sprites",[]))} imported sprites</text>',f'<image x="32" y="{y+12}" width="{w*factor}" height="{h*factor}" href="data:image/png;base64,{base64.b64encode(path.read_bytes()).decode()}"/>']
    sheet.append('</svg>')
    return {'docs/baseline/reference/arena-layout.svg':'\n'.join(parts).encode(),
            'docs/baseline/reference/original-sprites.svg':'\n'.join(sheet).encode()}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1])
    parser.add_argument('--check',action='store_true',help='Validate capture against saved outputs without writing')
    args=parser.parse_args();root=args.root.resolve()
    if not (root/'baseline').is_dir():
        parser.error('Unity sources are archived. See docs/baseline/README.md and use --root with the archive checkout.')
    outputs,scene,inventory=capture(root)
    mismatches=[]
    for relative,content in outputs.items():
        target=root/relative
        if args.check:
            if not target.exists() or target.read_bytes()!=content:
                mismatches.append(relative)
        else:
            require(not target.resolve().is_relative_to((root/'baseline').resolve()),'Refusing to write original baseline')
            target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(content)
    if mismatches:
        print('Stale outputs: '+', '.join(mismatches),file=sys.stderr);return 1
    frames=sum(len(a.get('sprites',[])) for a in inventory['assets'])
    print(f"{'Checked' if args.check else 'Generated'} {len(outputs)} references; {len(scene['serialized_files'])} serialized source files, {len(inventory['assets'])} assets, {frames} imported sprite frames; baseline hashes unchanged.")
    return 0

if __name__=='__main__':
    raise SystemExit(main())
