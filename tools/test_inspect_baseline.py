#!/usr/bin/env python3
"""Focused integrity checks for the legacy-data capture. Run with python3 -B."""
import json
from pathlib import Path
import struct
import subprocess
import unittest

from inspect_baseline import geometry, serialized

ROOT = Path(__file__).resolve().parents[1]


def transform(position, rotation=None, scale=None, parent=0, game=1):
    return {'m_LocalPosition':dict(zip('xyz',position)),
            'm_LocalRotation':rotation or {'x':0,'y':0,'z':0,'w':1},
            'm_LocalScale':dict(zip('xyz',scale or (1,1,1))),
            'm_Father':{'m_FileID':0,'m_PathID':parent},
            'm_GameObject':{'m_FileID':0,'m_PathID':game}}


class CaptureIntegrity(unittest.TestCase):
    def fixture(self, name):
        source = 'baseline/Assets/' + name
        if (ROOT / source).is_file():
            return (ROOT / source).read_bytes()
        # A full clone retains the Unity fixtures in the last archive revision.
        try:
            return subprocess.check_output(['git', 'show', '5c79bf19d2c2c48df356208af0be1d013a431925:' + source],
                                           cwd=ROOT, stderr=subprocess.DEVNULL)
        except (FileNotFoundError, subprocess.CalledProcessError):
            self.skipTest('Historical Unity fixtures require a full clone or archive checkout')

    def test_truncated_source_is_rejected(self):
        data=self.fixture('1level.unity')
        with self.assertRaisesRegex(ValueError,'file size mismatch'):
            serialized(data[:-1],'truncated')

    def test_unsupported_format_is_rejected(self):
        data=bytearray(self.fixture('1level.unity'))
        struct.pack_into('>I',data,8,8)
        with self.assertRaisesRegex(ValueError,'unsupported serialized version'):
            serialized(bytes(data),'unsupported')

    def test_metadata_boundary_is_checked(self):
        data=bytearray(self.fixture('1level.unity'))
        metadata=struct.unpack_from('>I',data)[0]
        struct.pack_into('>I',data,0,metadata+1)
        with self.assertRaisesRegex(ValueError,'metadata boundary mismatch'):
            serialized(bytes(data),'invalid metadata')

    def test_saved_values_override_script_defaults(self):
        scene=serialized(self.fixture('1level.unity'),'level')
        camera=next(r['data'] for r in scene['objects'] if r['type']=='Camera')
        self.assertEqual(scene['object_count'],197)
        self.assertTrue(camera['orthographic'])
        self.assertEqual(camera['orthographic size'],14)
        plane=serialized(self.fixture('Prefabs/plein.prefab'),'plane')
        spawner=next(r['data'] for r in plane['objects'] if 'health' in r['data'])
        self.assertEqual(spawner['health'],3)

    def hierarchy(self):
        def game(i,name,active):
            return {'id':i,'type':'GameObject','data':{'m_Name':name,'m_IsActive':active,'m_TagString':'Untagged','m_Layer':0}}
        return {'objects':[
            game(1,'parent',False),game(2,'child',True),
            {'id':11,'type':'Transform','data':transform((10,20,0),{'x':0,'y':0,'z':2**-0.5,'w':2**-0.5},(-2,3,1),game=1)},
            {'id':12,'type':'Transform','data':transform((1,2,0),parent=11,game=2)},
            {'id':13,'type':'BoxCollider2D','data':{'m_GameObject':{'m_FileID':0,'m_PathID':2},'m_Enabled':1,'m_Center':{'x':0,'y':0},'m_Size':{'x':2,'y':2}}},
        ]}

    def test_parent_rotation_mirroring_and_inactive_state(self):
        doc=self.hierarchy();geometry(doc)
        child=next(e for e in doc['entities'] if e['id']==2)
        self.assertFalse(child['active_in_hierarchy'])
        for actual,expected in zip(child['world_position'],(4,18,0)):
            self.assertAlmostEqual(actual,expected)
        corner=next(c['world_polygon'][0] for c in child['components'] if c['type']=='BoxCollider2D')
        for actual,expected in zip(corner,(7,20,0)):
            self.assertAlmostEqual(actual,expected)

    def test_hierarchy_cycle_is_rejected(self):
        doc=self.hierarchy();doc['objects'][2]['data']['m_Father']['m_PathID']=12
        with self.assertRaisesRegex(ValueError,'hierarchy cycle'):
            geometry(doc)

    def test_source_rectangles_are_not_downscaled_texture_rectangles(self):
        assets=json.loads((ROOT/'docs/baseline/assets.json').read_text())['assets']
        explosion=next(a for a in assets if a['path'].endswith('/explosion.png'))
        first=explosion['sprites'][0]
        self.assertEqual(first['source_rect_top_left'],{'x':0.0,'y':0.0,'width':512.0,'height':256.0})
        self.assertAlmostEqual(first['imported_rect_bottom_left']['width'],512/3,places=4)
        self.assertEqual(len(explosion['sprites']),6)
        rocket=next(a for a in assets if a['path'].endswith('/rocket.png'))
        self.assertEqual(rocket['sprites'][0]['source_rect_top_left']['width'],640)


if __name__=='__main__':
    unittest.main()
