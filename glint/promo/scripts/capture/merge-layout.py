"""v2: merges layout-recorder.json / layout-editor.json / layout-export.json (05/04 scripts) into pages/layout.json
with the keys the promo scenes read (same keys as v1). Usage: python3 merge-layout.py <WORK/pages>"""
import json, os, sys
d = sys.argv[1]
R = json.load(open(os.path.join(d, 'layout-recorder.json')))
E = json.load(open(os.path.join(d, 'layout-editor.json')))
X = json.load(open(os.path.join(d, 'layout-export.json')))
EI = json.load(open(os.path.join(d, 'editor-info.json')))
XI = json.load(open(os.path.join(d, 'export-info.json')))
c = EI['clips']; z = EI['zooms']; o = EI['overlays'][0]
cut = c[0]['sourceEnd'] - c[0]['sourceStart']
S = {
    'editor': (f"project «Glint — главная» 2560x1600 (the RU landing take): clip 1 = 0–{cut:g} s @1x, clip 2 = {c[1]['sourceStart']:g}–{c[1]['sourceEnd']:g} s @{c[1]['speed']:g}x "
               f"(output {EI['duration']:.2f} s, cut at output {cut:g} s); {len(z)} auto-zooms found by Glint ("
               + ', '.join(f"{zz['scale']:g}x src {zz['start']:.2f}–{zz['end']:.2f}" for zz in z)
               + f"); text «{o['text']}» output {o['start']:g}–{o['end']:g} s (caption style); '{EI['bg']}' background, v2 frame + macOS dark bar, watermark on; "
               f"nothing selected; playhead {EI['playhead']:g} s; timeline fitted («Целиком»); inspector tab «Фон»"),
    'export': 'MP4 selected, 1080p selected (4K enabled), 30 fps, quality «Высокое», watermark on, codecs H.264 · только видео; formats: ' + ' | '.join(XI['sel']),
}
out = {
    '_about': 'v2 (redesigned Glint UI, RU). CSS-px bounding boxes {x,y,w,h} in page coordinates of a 1440x900 viewport. The PNGs are deviceScaleFactor 2 (2880x1800): multiply by 2 for image pixels.',
    'version': 2,
    'viewport': {'w': 1440, 'h': 900, 'dsf': 2},
    'recorder-ru.png': {
        'startButton': R['recorder']['startButton'],
        'micRow': R['recorder']['micRow'],
        'previewStage': R['recorder']['previewStage'],
        'optionsColumn': R['recorder']['options'],
        'settingsBlock': R['recorder']['settings'],
        'title': R['recorder']['title'],
        '_state': 'setup view «Запись экрана»: microphone on (fake device, level meter live), camera off, system audio off, countdown 3, 30 fps, quality high; big round REC button «Начать запись» [Enter]; nothing hovered/focused',
    },
    'recorder-countdown-ru.png': {
        'countdownNumber3': R['countdown']['countdownNumber3'],
        'countdownTitle': R['countdown']['title'],
        'countdownHint': R['countdown']['hint'],
        '_state': 'countdown overlay (near-opaque #0E0E10): mono «● ЗАПИСЬ НАЧНЁТСЯ ЧЕРЕЗ», numeral «3» Onest 700 white (animation frozen at 420 ms = settled), hint «Нажмите [Esc], чтобы отменить» + «Отменить» button',
    },
    'editor-ru.png': {
        'previewCanvas': E['editorPreviewCanvas'],
        'cutMarker': E['timelineCutMarker'],
        'cutX': E['timelineCutX'],
        'splitTool': E['splitTool'],
        'speedBadge2x': E['speedBadge2x'],
        'firstClip': E['firstClip'],
        'secondClip2x': E['secondClip'],
        'textTrackBlock': E['textTrackBlock'],
        'zoomTrackBlock': E['zoomTrackBlock'],
        'zoomTrackBlocks': E['zoomTrackBlocks'],
        'playheadX': E['playhead']['x'],
        'timelineToolbar': E['timeline'],
        'exportTopbarButton': E['exportTopbarButton'],
        '_state': S['editor'],
    },
    'export-ru.png': {
        'dialog': X['exportDialog'],
        'mp4Card': X['exportMp4Card'],
        'webmCard': X['exportWebmCard'],
        'gifCard': X['exportGifCard'],
        'segment4k': X['export4kSegment'],
        'segment1080p': X['export1080Segment'],
        'exportButton': X['exportButton'],
        'watermarkRow': X['exportWatermarkRow'],
        '_state': S['export'],
    },
}
json.dump(out, open(os.path.join(d, 'layout.json'), 'w'), indent=1, ensure_ascii=False)
print('ok', os.path.join(d, 'layout.json'))
