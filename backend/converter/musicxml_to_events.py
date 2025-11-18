#!/usr/bin/env python3
import sys
import json
from music21 import converter, tempo, note, chord

def main():
    if len(sys.argv) < 2:
        print("Usage: musicxml_to_events.py input.musicxml", file=sys.stderr)
        sys.exit(1)

    input_path = sys.argv[1]

    # Parse MusicXML
    score = converter.parse(input_path)

    # Default tempo
    bpm = 120.0
    for el in score.recurse():
        if isinstance(el, tempo.MetronomeMark):
            if el.number:
                bpm = float(el.number)
            break

    seconds_per_quarter = 60.0 / bpm

    # First part only (minimal vertical slice)
    try:
        part = score.parts[0]
    except:
        part = score.flatten()

    events = []

    for el in part.recurse():
        if isinstance(el, note.Note):
            pitch = int(el.pitch.midi)
            start_q = float(el.offset)
            dur_q = float(el.quarterLength)
            start_sec = start_q * seconds_per_quarter
            dur_sec = max(dur_q * seconds_per_quarter, 0.05)
            events.append({
                "pitch": pitch,
                "start": start_sec,
                "duration": dur_sec
            })

        elif isinstance(el, chord.Chord):
            start_q = float(el.offset)
            dur_q = float(el.quarterLength)
            start_sec = start_q * seconds_per_quarter
            dur_sec = max(dur_q * seconds_per_quarter, 0.05)
            for n in el.notes:
                pitch = int(n.pitch.midi)
                events.append({
                    "pitch": pitch,
                    "start": start_sec,
                    "duration": dur_sec
                })

    events.sort(key=lambda e: e["start"])

    out = {"events": events}
    print(json.dumps(out))

if __name__ == "__main__":
    main()

