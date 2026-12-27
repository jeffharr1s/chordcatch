import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { FingerView } from "@/src/components/FingerView";
import { CircleOfFifths } from "@/src/components/CircleOfFifths";
import { usePanelSize, useWideLayout } from "@/src/components/SongPanels";
import { colors, type ChordSection } from "@/src/lib/api";
import {
  chordNumber,
  chordTones,
  findCurrentChartIndex,
  intervalLabel,
  getChartProgression,
  getNextChartChord,
  getScaleNotes,
  mainChords,
  parseKey,
  positionFrets,
  SCALE_OPTIONS,
  type ScaleName,
} from "@/src/lib/music-theory";

type Props = {
  keyGuess: string | null;
  currentChord: string | null;
  bpm: number | null;
  chart: ChordSection[];
  live?: boolean; // currentChord comes straight from the mic
  heard?: string[]; // chords heard so far, shown until there is a chart
};

// 1, 4 and 5 each keep one color everywhere, so a repeating pattern is easy to spot.
const NUMBER_COLORS: Record<number, string> = { 1: "#FFFFFF", 4: "#FACC15", 5: "#7DD3FC" };
const OTHER_CHORD_COLOR = "#A1A1AA";

const STRINGS = [
  { name: "e", pitch: 4 },
  { name: "B", pitch: 11 },
  { name: "G", pitch: 7 },
  { name: "D", pitch: 2 },
  { name: "A", pitch: 9 },
  { name: "E", pitch: 4 },
];
const FRET_COUNT = 22;
// Frets with inlay dots on a real guitar neck. 12 is the octave: the note
// pattern starts over there, so it gets the double dot and a highlighted band.
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21]);
const OCTAVE_FRET = 12;
const CHROMATIC_NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

type FretboardProps = {
  notes: Set<string>; // which notes get a dot
  root: string; // highlighted in amber
  label: (note: string) => string; // text inside each dot
  wide: boolean;
  positions: Set<number>; // frets with a soft "put your hand here" band
};

// Note on the low E string at fret n, shown under the marker frets as a landmark.
const lowENote = (fret: number) => CHROMATIC_NOTES[(4 + fret) % 12];

function Fretboard({ notes, root, label, wide, positions }: FretboardProps) {
  // Computer: frets stretch to fill the panel and dots get bigger. Phone: fixed width, scrolls sideways.
  const cell = wide ? styles.fretCellWide : styles.fretCell;

  const neck = (
    <View style={wide ? styles.neckWide : undefined}>
      {STRINGS.map((string, stringIndex) => (
        <View key={`${string.name}-${stringIndex}`} style={[styles.fretRow, wide && styles.fretRowWide]}>
          <Text style={styles.stringName}>{string.name}</Text>
          {Array.from({ length: FRET_COUNT }, (_, fretIndex) => {
            const fret = fretIndex + 1;
            const note = CHROMATIC_NOTES[(string.pitch + fret) % 12];
            const tone = toneStyle(intervalLabel(root, note));
            return (
              <View key={fret} style={[cell, positions.has(fret) && styles.positionCell]}>
                {notes.has(note) ? (
                  <View style={[styles.noteDot, wide && styles.noteDotWide, tone]}>
                    <Text style={[styles.noteText, wide && styles.noteTextWide, tone === styles.otherDot && styles.otherText]}>
                      {label(note)}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
      <View style={styles.fretNumbers}>
        <Text style={styles.stringName}> </Text>
        {Array.from({ length: FRET_COUNT }, (_, fretIndex) => {
          const fret = fretIndex + 1;
          const octave = fret === OCTAVE_FRET;
          return (
            <Text
              key={fret}
              style={[
                styles.fretNumber,
                wide && styles.fretNumberWide,
                INLAY_FRETS.has(fret) && styles.inlayFretNumber,
                octave && styles.octaveFretNumber,
              ]}
            >
              {octave ? `${fret} ••` : fret}
            </Text>
          );
        })}
      </View>
      <View style={styles.fretNumbers}>
        <Text style={styles.stringName}> </Text>
        {Array.from({ length: FRET_COUNT }, (_, fretIndex) => {
          const fret = fretIndex + 1;
          return (
            <Text key={fret} style={[styles.fretNumber, wide && styles.fretNumberWide, styles.landmarkNote]}>
              {INLAY_FRETS.has(fret) ? lowENote(fret) : ""}
            </Text>
          );
        })}
      </View>
    </View>
  );

  if (wide) return <View style={styles.fretScroll}>{neck}</View>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.fretScroll}
      contentContainerStyle={styles.fretScrollContent}
    >
      {neck}
    </ScrollView>
  );
}

// Root, 3rd and 5th each get a color; everything else stays in the background.
function toneStyle(interval: string) {
  if (interval === "R") return styles.rootDot;
  if (interval === "3" || interval === "b3") return styles.thirdDot;
  if (interval === "5") return styles.fifthDot;
  return styles.otherDot;
}

function Legend({ view, labels }: { view: "scale" | "chord"; labels: LabelMode }) {
  const what = view === "chord" ? "chord" : "scale";
  return (
    <View style={styles.legend}>
      <LegendItem dot={styles.rootDot} text={view === "chord" ? "Chord root" : "Key root"} />
      <LegendItem dot={styles.thirdDot} text="3rd" />
      <LegendItem dot={styles.fifthDot} text="5th" />
      <LegendItem dot={styles.otherDot} text={view === "chord" ? "Other chord notes" : "Other scale notes"} />
      <View style={styles.legendItem}>
        <View style={[styles.legendSwatch, styles.positionCell]} />
        <Text style={styles.legendText}>Shaded = places to put your hand in this key</Text>
      </View>
      <Text style={styles.legendText}>12 •• = the pattern repeats from here</Text>
      <Text style={styles.legendText}>
        Amber fret numbers = the dots on your neck · bottom row = note on the low E string
      </Text>
      {labels === "intervals" ? (
        <Text style={styles.legendText}>
          R = root · b3/3 = minor/major third · 4 · 5 · b7/7 = flat/major seventh, counted from the {what} root
        </Text>
      ) : null}
    </View>
  );
}

function LegendItem({ dot, text }: { dot: object | null; text: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.noteDot, styles.legendDot, dot]} />
      <Text style={styles.legendText}>{text}</Text>
    </View>
  );
}

function Toggle<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.toggle}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.toggleOption, selected && styles.scaleOptionSelected]}
          >
            <Text style={[styles.scaleOptionText, selected && styles.scaleOptionTextSelected]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type NeckView = "scale" | "chord" | "circle" | "fingers";
type LabelMode = "notes" | "intervals";
export function ChordInsights({ keyGuess, currentChord, bpm, chart, live = false, heard = [] }: Props) {
  const charted = useMemo(() => getChartProgression(chart), [chart]);
  const showHeard = charted.length === 0 && heard.length > 0;
  const progression = showHeard ? heard : charted;
  const parsedKey = parseKey(keyGuess);
  const [selectedScale, setSelectedScale] = useState<ScaleName | null>(null);
  const defaultScale: ScaleName = parsedKey?.minor ? "minor-pentatonic" : "major-pentatonic";
  const activeScale = selectedScale ?? defaultScale;
  const scale = SCALE_OPTIONS.find((option) => option.name === activeScale)!;
  const nextChord = getNextChartChord(charted, currentChord);
  const currentIndex = showHeard
    ? heard.length - 1
    : findCurrentChartIndex(charted, currentChord);
  const displayKey = keyGuess?.trim() || "—";
  const scaleNotes = getScaleNotes(keyGuess, activeScale);
  const tones = chordTones(currentChord);
  const positions = new Set(positionFrets(keyGuess, FRET_COUNT));
  const [neckView, setNeckView] = useState<NeckView>("scale");
  const [labelMode, setLabelMode] = useState<LabelMode>("notes");
  // Computer screens: this card is the right-hand panel, so it can be larger.
  const wide = useWideLayout();
  // In the corner only the chord tiles show; the rest stays mounted but hidden.
  const size = usePanelSize();
  const mini = size === "mini";
  const bigTiles = size === "large" && styles.chordValueBig;

  const numberOf = (chord: string | null) => chordNumber(keyGuess, chord);
  // Without a key there are no numbers, so every chord stays plain.
  const colorOf = (chord: string | null) =>
    parsedKey ? { color: NUMBER_COLORS[numberOf(chord)?.degree ?? 0] ?? OTHER_CHORD_COLOR } : null;

  const progressionChords = progression.map((chord, index) => (
    <React.Fragment key={`${chord}-${index}`}>
      {index > 0 ? <Text style={styles.progressionSeparator}>|</Text> : null}
      <Text
        style={[
          styles.progressionChord,
          wide && styles.progressionChordWide,
          index === currentIndex && styles.progressionChordCurrent,
          colorOf(chord),
        ]}
      >
        {chord}
        {numberOf(chord) ? <Text style={styles.progressionNumber}> {numberOf(chord)?.label}</Text> : null}
      </Text>
    </React.Fragment>
  ));

  return (
    <View style={[styles.card, wide && styles.cardWide]} testID="jam-callout">
      <View style={styles.chordRow}>
        <View style={[styles.chordTile, styles.currentTile]}>
          <Text style={styles.label}>{live ? "CURRENT · LIVE" : "CURRENT"}</Text>
          <View style={styles.chordValueRow}>
            <Text style={[styles.chordValue, bigTiles, colorOf(currentChord)]} testID="current-chord">
              {currentChord ?? "—"}
            </Text>
            <Text style={[styles.chordNumber, colorOf(currentChord)]}>{numberOf(currentChord)?.label}</Text>
          </View>
        </View>
        <View style={styles.chordTile}>
          <Text style={styles.label}>NEXT IN CHART</Text>
          <View style={styles.chordValueRow}>
            <Text style={[styles.chordValue, bigTiles, colorOf(nextChord)]}>{nextChord ?? "—"}</Text>
            <Text style={[styles.chordNumber, colorOf(nextChord)]}>{numberOf(nextChord)?.label}</Text>
          </View>
        </View>
        {parsedKey ? (
          <View style={styles.mainChords} testID="main-chords">
            <Text style={styles.label}>MAIN CHORDS IN {displayKey}</Text>
            <View style={styles.mainChordRow}>
              {mainChords(keyGuess).map((chord) => (
                <Text key={chord} style={[styles.mainChord, colorOf(chord)]}>
                  {numberOf(chord)?.degree} = {chord}
                </Text>
              ))}
            </View>
          </View>
        ) : null}
      </View>
      <View style={mini && styles.hidden}>

      {/* Computer: key and tempo are already above the lyrics on the left. */}
      {wide ? null : (
        <View style={styles.metaRow}>
          <View>
            <Text style={styles.metaLabel}>KEY</Text>
            <Text style={styles.keyValue}>{displayKey}</Text>
          </View>
          <View style={styles.metaDivider} />
          <View>
            <Text style={styles.metaLabel}>TEMPO</Text>
            <Text style={styles.metaValue}>{bpm ? `${bpm} BPM` : "—"}</Text>
          </View>
        </View>
      )}

      {(wide && charted.length === 0) || showHeard ? null : (
        <Text style={styles.caption}>
          “Next” follows the generated chart order after the detected chord; it is not a live prediction.
        </Text>
      )}

      <View style={[styles.section, wide && styles.sectionWide]}>
        <Text style={styles.sectionTitle}>{showHeard ? "CHORDS HEARD" : "CHORD PROGRESSION"}</Text>
        {progression.length === 0 ? (
          <Text style={styles.emptyText}>Waiting for a chord chart.</Text>
        ) : wide ? (
          <View style={[styles.progressionRow, styles.progressionWrap]}>{progressionChords}</View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.progressionRow}>{progressionChords}</View>
          </ScrollView>
        )}
      </View>

      <View style={[styles.section, wide && styles.sectionWide]}>
        <View style={styles.neckControls}>
          <Toggle
            options={[
              { value: "scale", label: "Scale" },
              { value: "chord", label: "Chord tones (arpeggio)" },
              { value: "fingers", label: "Fingers" },
              { value: "circle", label: "Circle of fifths" },
            ]}
            value={neckView}
            onChange={setNeckView}
          />
          {/* Notes/Intervals labels the neck, so the circle has no use for it. */}
          {neckView === "circle" || neckView === "fingers" ? null : (
            <Toggle
              options={[
                { value: "notes", label: "Notes" },
                { value: "intervals", label: "Intervals" },
              ]}
              value={labelMode}
              onChange={setLabelMode}
            />
          )}
        </View>
        {neckView === "fingers" ? (
          <FingerView currentChord={currentChord} chords={[...progression, ...mainChords(keyGuess)]} />
        ) : neckView === "circle" ? (
          <CircleOfFifths keyGuess={keyGuess} currentChord={currentChord} />
        ) : neckView === "chord" ? (
          <>
            <View style={styles.scaleHeading}>
              <Text style={styles.sectionTitle}>
                CHORD TONES FOR {tones.length > 0 ? currentChord : "CURRENT CHORD"}
              </Text>
            </View>
            {tones.length > 0 ? (
              <>
                <Text style={styles.scaleNotes}>
                  {tones.map((t) => `${t.note} (${t.role})`).join("  ·  ")}
                </Text>
                <Fretboard
                  positions={positions}
                  notes={new Set(tones.map((t) => t.note))}
                  root={tones[0].note}
                  label={(note) => (labelMode === "intervals" ? intervalLabel(tones[0].note, note) : note)}
                  wide={wide}
                />
                <Legend view="chord" labels={labelMode} />
              </>
            ) : (
              <Text style={styles.emptyText}>Chord tones appear when a chord is detected.</Text>
            )}
          </>
        ) : (
          <>
        <View style={styles.scaleHeading}>
          <Text style={styles.sectionTitle}>SCALE FOR {parsedKey ? displayKey : "KEY"}</Text>
          <Text style={styles.scaleName}>{scale.label.toUpperCase()}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.scaleOptions}>
            {SCALE_OPTIONS.map((option) => {
              const selected = option.name === activeScale;
              return (
                <Pressable
                  key={option.name}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  testID={`scale-${option.name}`}
                  onPress={() => setSelectedScale(option.name)}
                  style={[styles.scaleOption, selected && styles.scaleOptionSelected]}
                >
                  <Text style={[styles.scaleOptionText, selected && styles.scaleOptionTextSelected]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
        {parsedKey ? (
          <>
            <Text style={styles.scaleNotes}>{scaleNotes.join("  ·  ")}</Text>
            <Fretboard
              positions={positions}
              notes={new Set(scaleNotes)}
              root={parsedKey.root}
              label={(note) => (labelMode === "intervals" ? intervalLabel(parsedKey.root, note) : note)}
              wide={wide}
            />
            <Legend view="scale" labels={labelMode} />
          </>
        ) : (
          <Text style={styles.emptyText}>The fretboard appears when a key is detected.</Text>
        )}
          </>
        )}
      </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "rgba(10,10,10,0.72)",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginTop: 16,
  },
  // Sized so the whole panel, legend included, fits a maximised browser window.
  cardWide: { padding: 14, marginTop: 0 },
  sectionWide: { marginTop: 12 },
  progressionChordWide: { fontSize: 22 },
  progressionWrap: { flexWrap: "wrap", rowGap: 8 },
  hidden: { display: "none" },
  chordRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  chordTile: {
    minWidth: 124,
    justifyContent: "center",
    paddingHorizontal: 12,
    minHeight: 68,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: "#292725",
    borderWidth: 1,
    borderColor: colors.border,
  },
  label: { color: colors.amber, fontSize: 9, fontWeight: "800", letterSpacing: 1.4 },
  currentTile: { borderColor: colors.amber, borderWidth: 2 },
  chordValueRow: { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 2 },
  chordValue: { color: colors.text, fontSize: 28, fontWeight: "800" },
  chordValueBig: { fontSize: 56 },
  chordNumber: { color: colors.textDim, fontSize: 16, fontWeight: "700" },
  mainChords: { paddingHorizontal: 4 },
  mainChordRow: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 8 },
  mainChord: { color: colors.text, fontSize: 16, fontWeight: "700" },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 12,
    marginTop: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  metaLabel: { color: colors.textDim, fontSize: 9, fontWeight: "700", letterSpacing: 1.3 },
  keyValue: { color: colors.amber, fontSize: 17, fontWeight: "800", marginTop: 3 },
  metaValue: { color: colors.text, fontSize: 15, fontWeight: "700", marginTop: 5 },
  metaDivider: { height: 28, width: 1, backgroundColor: colors.border },
  caption: { color: colors.textDim, fontSize: 10, lineHeight: 15, marginTop: 8 },
  section: { marginTop: 16 },
  sectionTitle: { color: colors.textDim, fontSize: 10, fontWeight: "800", letterSpacing: 1.2 },
  progressionRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingTop: 10 },
  progressionChord: { color: colors.text, fontSize: 17, fontWeight: "700" },
  progressionNumber: { fontSize: 12, fontWeight: "600" },
  progressionChordCurrent: {
    backgroundColor: "rgba(245,158,11,0.30)",
    borderRadius: 6,
    paddingHorizontal: 6,
    overflow: "hidden",
  },
  progressionSeparator: { color: colors.amber, fontSize: 15 },
  emptyText: { color: colors.textDim, fontSize: 12, marginTop: 9 },
  scaleHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  scaleName: { color: colors.amber, fontSize: 10, fontWeight: "800", letterSpacing: 1.1 },
  scaleOptions: { flexDirection: "row", gap: 7, paddingTop: 10 },
  scaleOption: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scaleOptionSelected: { backgroundColor: "rgba(245,158,11,0.16)", borderColor: colors.amber },
  scaleOptionText: { color: colors.textDim, fontSize: 10, fontWeight: "600" },
  scaleOptionTextSelected: { color: colors.amber },
  scaleNotes: { color: colors.textDim, fontSize: 11, marginTop: 10, letterSpacing: 0.4 },
  fretScroll: { marginTop: 8 },
  fretScrollContent: { paddingRight: 4 },
  fretRow: {
    flexDirection: "row",
    height: 33,
    borderBottomWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.025)",
  },
  stringName: { width: 22, color: colors.textDim, fontSize: 10, textAlign: "center", textAlignVertical: "center" },
  fretCell: {
    width: 31,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: 1,
    borderColor: "rgba(255,255,255,0.13)",
  },
  noteDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E8E3D9",
  },
  rootDot: { backgroundColor: colors.amber },
  noteText: { color: "#171615", fontSize: 8, fontWeight: "800" },
  thirdDot: { backgroundColor: "#F472B6" },
  fifthDot: { backgroundColor: "#4ADE80" },
  otherDot: { backgroundColor: "#3F3F46" },
  otherText: { color: "#E4E4E7" },
  fretNumbers: { flexDirection: "row", alignItems: "center", height: 22 },
  fretNumber: { width: 31, color: colors.textDim, fontSize: 9, textAlign: "center" },
  neckWide: { width: "100%" },
  positionCell: { backgroundColor: "rgba(125,211,252,0.14)" },
  inlayFretNumber: { color: colors.amber, fontWeight: "700" },
  landmarkNote: { color: colors.textDim, fontWeight: "700" },
  neckControls: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 12 },
  toggle: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  toggleOption: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  legend: { marginTop: 8, flexDirection: "row", flexWrap: "wrap", columnGap: 18, rowGap: 6 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 8 },
  legendDot: { width: 14, height: 14, borderRadius: 7 },
  legendSwatch: { width: 14, height: 14, borderRadius: 3 },
  legendText: { color: colors.textDim, fontSize: 11 },
  octaveFretNumber: { fontWeight: "900", fontSize: 12 },
  fretRowWide: { height: 36 },
  fretCellWide: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: 1,
    borderColor: "rgba(255,255,255,0.13)",
  },
  noteDotWide: { width: 28, height: 28, borderRadius: 14 },
  noteTextWide: { fontSize: 11 },
  fretNumberWide: { flex: 1, width: undefined, fontSize: 11 },
});
