'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { FloatingAudioPlayer } from '@/components/FloatingAudioPlayer'
import { VoiceRecorder } from '@/components/VoiceRecorder'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { ph } from '@/lib/placeholders'
import {
  beatsPerBar, normalizeCells, clampTotalBars, MAX_BARS,
  beatTexts, hasBeatTexts, withBeatTexts, BEAT_TEXT_FIELDS,
  type BarData, type BeatTextField,
} from '@/lib/grille'
import {
  BeatContent, MarkerContent, RepeatBarline,
  isRepeatMarker, headerHeight, markerFontSize, repeatInsets, REPEAT_INSET,
  BeatTextStrip, beatTextHeight, splitMarker, toggleMarkerRepeat, setMarkerText,
  BAR_BORDER, BEAT_BORDER,
} from '@/components/GrilleGrid'
import { GrilleCondensed } from '@/components/GrilleCondensed'

/* ─── Types ─── */
interface Song { id: number; title: string; artist?: string; tempo?: number | null }
interface ChartData {
  id: number; groupId: number; songId?: number | null; title: string; tempo?: string | null
  keySignature?: string | null; timeSignature: string
  barsPerRow: number; totalBars: number; cells: unknown
  sons?: string | null; song?: { id: number; title: string } | null
}

type ChartSound = { bar?: number; label: string; url?: string }

/** Cible active dans la palette */
type ActiveTarget =
  | { bar: number; type: 'beat'; beat: number }
  | { bar: number; type: 'left' }
  | { bar: number; type: 'right' }

/* ─── Helpers ─── */


function parseChartSounds(value: string): ChartSound[] | null {
  const trimmed = value.trim()
  if (!trimmed) return []
  try {
    const parsed = JSON.parse(trimmed)
    if (!Array.isArray(parsed)) return null
    return parsed
      .map((item): ChartSound | null => {
        if (!item || typeof item !== 'object') return null
        const label = typeof item.label === 'string' ? item.label.trim() : ''
        const url = typeof item.url === 'string' ? item.url.trim() : undefined
        const bar = Number.isFinite(Number(item.bar)) ? Number(item.bar) : undefined
        if (!label && !url) return null
        return { bar, label: label || url || 'Son', url }
      })
      .filter((item): item is ChartSound => Boolean(item))
  } catch {
    return null
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/* ─── Palette data ─── */
/** Couleurs de fond des mesures : teintes claires, les accords restent lisibles.
 *  Les intitulés sont indicatifs — libre à chacun de les utiliser autrement. */
const BAR_COLORS: { label: string; val: string }[] = [
  { label: 'Aucune', val: '' },
  { label: 'Jaune',  val: '#fef3c7' },
  { label: 'Vert',   val: '#dcfce7' },
  { label: 'Bleu',   val: '#dbeafe' },
  { label: 'Violet', val: '#ede9fe' },
  { label: 'Rose',   val: '#fce7f3' },
  { label: 'Orange', val: '#ffedd5' },
  { label: 'Cyan',   val: '#cffafe' },
  { label: 'Gris',   val: '#e5e7eb' },
]

const ROOT_NOTES = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B']
const QUALITIES = [
  { label: 'M', val: '', title: 'Majeur (rien)' },
  { label: 'm', val: 'm', title: 'Mineur' },
  { label: '7', val: '7', title: 'Dominante 7' },
  { label: 'M7', val: 'M7', title: 'Majeur 7' },
  { label: 'm7', val: 'm7', title: 'Mineur 7' },
  { label: 'mM7', val: 'mM7', title: 'Mineur maj7' },
  { label: 'dim', val: 'dim', title: 'Diminué' },
  { label: '°7', val: '°7', title: 'Dim 7' },
  { label: 'aug', val: 'aug', title: 'Augmenté' },
  { label: '+', val: '+', title: 'Augmenté' },
  { label: 'sus2', val: 'sus2', title: 'Sus2' },
  { label: 'sus4', val: 'sus4', title: 'Sus4' },
  { label: '6', val: '6', title: 'Sixte' },
  { label: 'm6', val: 'm6', title: 'Mineur sixte' },
  { label: '9', val: '9', title: '9e' },
  { label: 'M9', val: 'M9', title: 'Maj 9' },
  { label: 'm9', val: 'm9', title: 'Mineur 9' },
  { label: 'add9', val: 'add9', title: 'Add 9' },
  { label: '11', val: '11', title: '11e' },
  { label: '13', val: '13', title: '13e' },
  { label: '7b5', val: '7b5', title: 'Dom 7b5' },
  { label: '7#5', val: '7#5', title: 'Dom 7#5' },
  { label: '7b9', val: '7b9', title: 'Dom 7b9' },
  { label: '7#9', val: '7#9', title: 'Dom 7#9' },
]
const BEAT_SYMBOLS = [
  { label: '%', val: '%', title: 'Simile (répéter la mesure)' },
  { label: '/', val: '/', title: 'Temps vide' },
  { label: '-', val: '-', title: 'Tenir / prolonger' },
]
const LEFT_MARKERS = [
  { label: '||:', val: '||:', title: 'Début de répétition' },
  { label: 'Segno', val: 'Segno', title: 'Segno (renvoi)' },
]
const RIGHT_MARKERS = [
  { label: ':||', val: ':||', title: 'Fin de répétition' },
  { label: ':|:', val: ':|:', title: 'Double répétition' },
  { label: 'Coda', val: 'Coda', title: 'Coda' },
  { label: 'D.C.', val: 'D.C.', title: 'Da Capo' },
  { label: 'D.S.', val: 'D.S.', title: 'Dal Segno' },
  { label: 'Fine', val: 'Fine', title: 'Fine (fin)' },
  { label: 'al Coda', val: 'al Coda', title: 'al Coda' },
  { label: '⌢', val: '⌢', title: 'Fermate' },
  { label: '(x2)', val: '(x2)', title: 'Répéter 2 fois' },
]
const TIME_SIGS = ['4/4', '3/4', '6/8', '2/4', '5/4', '12/8', '2/2']
const BARS_PER_ROW_OPTIONS = [2, 3, 4, 6]
const TOTAL_BARS_OPTIONS = [8, 16, 24, 32, 48, 64, 80]
const TEST_ACCOUNT_EMAIL = 'testeur@solaupiano.fr'
const MIN_GRID_TEXT_SIZE = 9
const MAX_GRID_TEXT_SIZE = 22
const DEFAULT_GRID_TEXT_SIZE = 12

/* ─── Main editor ─── */
export default function GrilleEditorPage({ params }: { params: { id: string; grilleId: string } }) {
  const { data: session } = useSession()
  const searchParams = useSearchParams()
  const groupId = params.id
  const grilleId = params.grilleId

  const [chart, setChart] = useState<ChartData | null>(null)
  const [cells, setCells] = useState<BarData[]>([])
  const [sons, setSons] = useState('')
  const [groupRole, setGroupRole] = useState('MEMBRE')
  const [groupName, setGroupName] = useState('')
  const [groupSongs, setGroupSongs] = useState<Song[]>([])
  const [loading, setLoading] = useState(true)

  // Active target
  const [active, setActive] = useState<ActiveTarget | null>(null)
  // Colorier toute la ligne d'un coup (un refrain tient souvent sur une ligne entière)
  const [colorWholeRow, setColorWholeRow] = useState(false)
  // Mode plein écran : lecture seule, sans les barres d'outils (pupitre en répétition)
  const [isFullscreen, setIsFullscreen] = useState(false)
  // Vue repliée : affichage seulement, les mesures enregistrées ne bougent pas.
  const [condensed, setCondensed] = useState(false)
  // État d'avant la dernière action sur une ligne (suppression ou collage),
  // conservé pour pouvoir revenir en arrière d'un clic.
  const [rowUndo, setRowUndo] = useState<
    { label: string; cells: BarData[]; totalBars: number } | null
  >(null)
  // Ligne copiée, en attente d'être collée sur une autre ligne.
  const [copiedRow, setCopiedRow] = useState<{ rowIdx: number; bars: BarData[] } | null>(null)
  const [inputVal, setInputVal] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // Copy / paste
  const [copiedBar, setCopiedBar] = useState<BarData | null>(null)
  const [copiedFromIdx, setCopiedFromIdx] = useState<number | null>(null)
  const [copyFeedback, setCopyFeedback] = useState(false)
  const copyFeedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Save state
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingCellsRef = useRef<BarData[]>([])

  // Settings modal
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsForm, setSettingsForm] = useState({
    title: '', tempo: '', keySignature: '', timeSignature: '4/4',
    barsPerRow: 4, totalBars: 32, songId: '',
  })
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [gridTextSize, setGridTextSize] = useState(DEFAULT_GRID_TEXT_SIZE)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [exportPdfMessage, setExportPdfMessage] = useState('')

  const updateGridTextSize = (delta: number) => {
    setGridTextSize((value) => Math.max(MIN_GRID_TEXT_SIZE, Math.min(MAX_GRID_TEXT_SIZE, value + delta)))
  }

  useEffect(() => {
    const saved = window.localStorage.getItem(`solaupiano:grid-text-size:${grilleId}`)
    const parsed = saved ? Number(saved) : DEFAULT_GRID_TEXT_SIZE
    if (Number.isFinite(parsed)) {
      setGridTextSize(Math.max(MIN_GRID_TEXT_SIZE, Math.min(MAX_GRID_TEXT_SIZE, parsed)))
    }
  }, [grilleId])

  useEffect(() => {
    window.localStorage.setItem(`solaupiano:grid-text-size:${grilleId}`, String(gridTextSize))
  }, [grilleId, gridTextSize])

  // Ouverture directe en plein écran (lien « ⛶ » depuis le répertoire)
  useEffect(() => {
    if (searchParams.get('plein') === '1') setIsFullscreen(true)
  }, [searchParams])

  // Échap quitte le plein écran
  useEffect(() => {
    if (!isFullscreen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsFullscreen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isFullscreen])

  /* Fetch */
  const fetchData = useCallback(async () => {
    const [chartRes, grpRes, songsRes] = await Promise.all([
      fetch(`/api/grilles/${grilleId}`),
      fetch(`/api/groupes/${groupId}`),
      fetch(`/api/groupes/${groupId}/morceaux`),
    ])
    if (chartRes.ok) {
      const data: ChartData = await chartRes.json()
      setChart(data)
      const bpb = beatsPerBar(data.timeSignature)
      setCells(normalizeCells(data.cells, data.totalBars, bpb))
      setSons(data.sons ?? '')
    }
    if (grpRes.ok) {
      const g = await grpRes.json()
      const me = g.members?.find((m: any) => m.userId === Number(session?.user?.id))
      const role = session?.user?.siteRole === 'ADMIN' ? 'CHEF' : (me?.groupRole || 'MEMBRE')
      setGroupRole(role)
      setGroupName(g.name)
    }
    if (songsRes.ok) setGroupSongs(await songsRes.json())
    setLoading(false)
  }, [session, grilleId, groupId])

  useEffect(() => { if (session) fetchData() }, [session, fetchData])

  /* Auto-save */
  const scheduleSave = (newCells: BarData[], keepRowUndo = false) => {
    // Toute modification rend caduque l'annulation d'une action de ligne :
    // restaurer l'état d'avant écraserait la saisie qui vient d'être faite.
    // (Sauf quand c'est l'action de ligne elle-même qui déclenche la sauvegarde.)
    if (!keepRowUndo) setRowUndo(null)
    pendingCellsRef.current = newCells
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(async () => {
      setSaving(true)
      await fetch(`/api/grilles/${grilleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cells: pendingCellsRef.current }),
      })
      setSaving(false)
      setSavedAt(new Date())
    }, 800)
  }

  /* Save sons */
  const sonsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleSonsChange = (val: string) => {
    setSons(val)
    if (sonsTimerRef.current) clearTimeout(sonsTimerRef.current)
    sonsTimerRef.current = setTimeout(async () => {
      await fetch(`/api/grilles/${grilleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sons: val }),
      })
    }, 800)
  }

  const isChef = groupRole === 'CHEF'
  const readOnlyTestAccount = session?.user?.email === TEST_ACCOUNT_EMAIL
  const canEditGrid = isChef && !readOnlyTestAccount
  // En plein écran la grille est en lecture seule (pupitre) : pas de palette d'édition
  const gridEditable = canEditGrid && !isFullscreen && !condensed

  /* Ouvrir une cible dans la palette */
  const openTarget = (target: ActiveTarget) => {
    setActive(target)
    if (target.type === 'beat') {
      setInputVal(cells[target.bar]?.b[target.beat] || '')
    } else if (target.type === 'left') {
      setInputVal(cells[target.bar]?.l || '')
    } else {
      setInputVal(cells[target.bar]?.r || '')
    }
    setTimeout(() => inputRef.current?.focus(), 50)
  }

  const closeCell = () => setActive(null)

  /* Mettre à jour la valeur active */
  const applyValue = (val: string) => {
    if (!active) return
    setInputVal(val)
    const newCells = cells.map((bar, i) => {
      if (i !== active.bar) return bar
      if (active.type === 'left') return { ...bar, l: val }
      if (active.type === 'right') return { ...bar, r: val }
      return { ...bar, b: bar.b.map((beat, j) => j === (active as any).beat ? val : beat) }
    })
    setCells(newCells)
    scheduleSave(newCells)
  }

  /* Enregistrement immédiat quand le NOMBRE de mesures change (et pas seulement
     leur contenu) : il faut envoyer totalBars en même temps que les mesures. */
  const saveStructure = async (newCells: BarData[], newTotal: number) => {
    // Un auto-save differé porterait sur les mesures d'avant : on l'annule.
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    pendingCellsRef.current = newCells
    setSaving(true)
    await fetch(`/api/grilles/${grilleId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cells: newCells, totalBars: newTotal }),
    })
    setSaving(false)
    setSavedAt(new Date())
  }

  /* Supprimer une ligne entière : les mesures suivantes remontent d'un cran. */
  const deleteRow = async (rowIdx: number) => {
    if (!chart || !gridEditable) return
    const bpr = chart.barsPerRow
    const start = rowIdx * bpr
    const removed = cells.slice(start, start + bpr)
    if (removed.length === 0) return
    // On ne laisse jamais une grille sans aucune mesure.
    if (cells.length - removed.length < 1) return

    const newCells = [...cells.slice(0, start), ...cells.slice(start + bpr)]
    const lastBar = Math.min(start + bpr, cells.length)
    setRowUndo({
      label: `Ligne ${rowIdx + 1} supprimée (mesures ${start + 1} à ${lastBar}) — les suivantes ont remonté`,
      cells,
      totalBars: chart.totalBars,
    })
    setActive(null)
    setCopiedRow(null)
    setCells(newCells)
    setChart({ ...chart, totalBars: newCells.length })
    await saveStructure(newCells, newCells.length)
  }

  /* Insérer une ligne vide au-dessus (below=false) ou en dessous de la ligne donnée :
     les mesures suivantes descendent d'un cran. */
  const insertRow = async (rowIdx: number, below: boolean) => {
    if (!chart || !gridEditable) return
    const bpr = chart.barsPerRow
    const bpb = beatsPerBar(chart.timeSignature)
    if (cells.length + bpr > MAX_BARS) { alert(`Une grille ne peut pas dépasser ${MAX_BARS} mesures.`); return }
    // Une dernière ligne incomplète est d'abord complétée, pour garder les lignes alignées.
    const at = below ? Math.min((rowIdx + 1) * bpr, Math.ceil(cells.length / bpr) * bpr) : rowIdx * bpr
    const base = [...cells]
    while (base.length < at) base.push({ l: '', b: Array(bpb).fill(''), r: '' })
    const vides: BarData[] = Array.from({ length: bpr }, () => ({ l: '', b: Array(bpb).fill(''), r: '' }))
    const newCells = [...base.slice(0, at), ...vides, ...base.slice(at)]
    setRowUndo({
      label: `Ligne vide insérée ${below ? 'sous' : 'au-dessus de'} la ligne ${rowIdx + 1} — les suivantes ont descendu`,
      cells,
      totalBars: chart.totalBars,
    })
    setActive(null)
    setCopiedRow(null)
    setCells(newCells)
    setChart({ ...chart, totalBars: newCells.length })
    await saveStructure(newCells, newCells.length)
  }

  /* Copier une ligne entière (mise de côté, rien n'est modifié). */
  const copyRow = (rowIdx: number) => {
    if (!chart || !gridEditable) return
    const bpr = chart.barsPerRow
    const start = rowIdx * bpr
    const bars = cells.slice(start, start + bpr).map((bar) => ({
      l: bar.l, b: [...bar.b], r: bar.r, c: bar.c || '',
      ...(bar.n ? { n: [...bar.n] } : {}), ...(bar.s ? { s: [...bar.s] } : {}),
    }))
    if (bars.length === 0) return
    setCopiedRow({ rowIdx, bars })
  }

  /* Coller la ligne copiée sur une autre ligne (le nombre de mesures ne change pas). */
  const pasteRow = (rowIdx: number) => {
    if (!chart || !copiedRow || !gridEditable) return
    const bpr = chart.barsPerRow
    const bpb = beatsPerBar(chart.timeSignature)
    const start = rowIdx * bpr
    // La dernière ligne peut être incomplète : on ne colle que ce qui tient,
    // sans jamais rallonger la grille dans le dos de l'utilisateur.
    const count = Math.min(copiedRow.bars.length, cells.length - start)
    if (count <= 0) return

    const newCells = cells.map((bar, i) => {
      const k = i - start
      if (k < 0 || k >= count) return bar
      const src = copiedRow.bars[k]
      const beats = src.b.length < bpb
        ? [...src.b, ...Array(bpb - src.b.length).fill('')]
        : src.b.slice(0, bpb)
      let pasted: BarData = { l: src.l, b: beats, r: src.r, c: src.c || '' }
      for (const f of BEAT_TEXT_FIELDS) pasted = withBeatTexts(pasted, beatTexts(src, bpb, f), f)
      return pasted
    })

    setRowUndo({
      label: `Ligne ${copiedRow.rowIdx + 1} collée sur la ligne ${rowIdx + 1}`,
      cells,
      totalBars: chart.totalBars,
    })
    setActive(null)
    setCells(newCells)
    scheduleSave(newCells, true)
  }

  /* Annuler la dernière action de ligne : on remet exactement les mesures d'avant. */
  const undoRowAction = async () => {
    if (!rowUndo || !chart) return
    const restored = rowUndo.cells
    const total = rowUndo.totalBars
    setRowUndo(null)
    setCells(restored)
    setChart({ ...chart, totalBars: total })
    await saveStructure(restored, total)
  }

  /* Texte libre posé au-dessus ('n') ou en dessous ('s') du temps actif */
  const setBeatText = (text: string, field: BeatTextField) => {
    if (!active || active.type !== 'beat' || !chart) return
    const bpb = beatsPerBar(chart.timeSignature)
    const beat = (active as any).beat as number
    const newCells = cells.map((bar, i) => {
      if (i !== active.bar) return bar
      const texts = beatTexts(bar, bpb, field)
      texts[beat] = text
      return withBeatTexts(bar, texts, field)
    })
    setCells(newCells)
    scheduleSave(newCells)
  }

  /* Couleur de fond de la mesure active (ou de toute sa ligne) */
  const setBarColor = (color: string) => {
    if (!active || !chart) return
    const bpr = chart.barsPerRow
    const rowStart = Math.floor(active.bar / bpr) * bpr
    const targets = colorWholeRow
      ? new Set(Array.from({ length: bpr }, (_, k) => rowStart + k))
      : new Set([active.bar])
    const newCells = cells.map((bar, i) => (targets.has(i) ? { ...bar, c: color } : bar))
    setCells(newCells)
    scheduleSave(newCells)
  }

  /* Palette : ajouter une racine */
  const appendRoot = (root: string) => {
    const cur = inputVal
    applyValue(cur && !cur.endsWith(' ') ? cur + ' ' + root : cur + root)
  }

  /* Palette : ajouter une qualité (sans espace) */
  const appendQuality = (quality: string) => {
    if (!quality) return
    applyValue(inputVal + quality)
  }

  /* Palette : ajouter un symbole de temps */
  const appendBeatSym = (sym: string) => {
    const cur = inputVal
    applyValue(cur && !cur.endsWith(' ') ? cur + ' ' + sym : cur + sym)
  }

  /* Backspace dernier token */
  const backspaceLast = () => {
    const trimmed = inputVal.trimEnd()
    const lastSpace = trimmed.lastIndexOf(' ')
    applyValue(lastSpace >= 0 ? trimmed.slice(0, lastSpace) : '')
  }

  /* Copier la mesure active */
  const copyCurrentBar = () => {
    if (!active) return
    const bar = cells[active.bar]
    setCopiedBar({
      l: bar.l, b: [...bar.b], r: bar.r, c: bar.c || '',
      ...(bar.n ? { n: [...bar.n] } : {}), ...(bar.s ? { s: [...bar.s] } : {}),
    })
    setCopiedFromIdx(active.bar)
    setCopyFeedback(true)
    if (copyFeedbackTimer.current) clearTimeout(copyFeedbackTimer.current)
    copyFeedbackTimer.current = setTimeout(() => setCopyFeedback(false), 1500)
  }

  /* Coller sur la mesure active */
  const pasteToCurrentBar = () => {
    if (!active || !copiedBar || !chart) return
    const bpb = beatsPerBar(chart.timeSignature)
    let beats = [...copiedBar.b]
    if (beats.length < bpb) beats = [...beats, ...Array(bpb - beats.length).fill('')]
    else beats = beats.slice(0, bpb)
    let newBar: BarData = { l: copiedBar.l, b: beats, r: copiedBar.r, c: copiedBar.c || '' }
    for (const field of BEAT_TEXT_FIELDS) {
      newBar = withBeatTexts(newBar, beatTexts(copiedBar, bpb, field), field)
    }
    const newCells = cells.map((bar, i) => i === active.bar ? newBar : bar)
    setCells(newCells)
    scheduleSave(newCells)
    // Mettre à jour l'input si on est sur un temps
    if (active.type === 'beat') setInputVal(beats[(active as any).beat] || '')
    else if (active.type === 'left') setInputVal(newBar.l)
    else setInputVal(newBar.r)
  }

  /* Navigation clavier */
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!active || !chart) return
    const bpb = beatsPerBar(chart.timeSignature)

    // Ctrl+C / Cmd+C : copier la mesure active
    if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
      e.preventDefault()
      copyCurrentBar()
      return
    }
    // Ctrl+V / Cmd+V : coller sur la mesure active
    if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
      e.preventDefault()
      pasteToCurrentBar()
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      if (active.type === 'beat') {
        if (e.shiftKey) {
          // Précédent
          if (active.beat > 0) openTarget({ bar: active.bar, type: 'beat', beat: active.beat - 1 })
          else if (active.bar > 0) openTarget({ bar: active.bar - 1, type: 'beat', beat: bpb - 1 })
        } else {
          // Suivant
          if (active.beat < bpb - 1) openTarget({ bar: active.bar, type: 'beat', beat: active.beat + 1 })
          else if (active.bar < cells.length - 1) openTarget({ bar: active.bar + 1, type: 'beat', beat: 0 })
        }
      }
    } else if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault()
      closeCell()
    }
  }

  /* Sauvegarde paramètres */
  const handleSettingsSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSettingsSaving(true)
    const newTotal = clampTotalBars(settingsForm.totalBars, chart?.totalBars ?? 32)
    const newBpb = beatsPerBar(settingsForm.timeSignature)
    const oldBpb = chart ? beatsPerBar(chart.timeSignature) : newBpb

    let newCells: BarData[] = cells.map((bar) => {
      let newBeats = bar.b
      if (newBpb > oldBpb) newBeats = [...newBeats, ...Array(newBpb - newBeats.length).fill('')]
      else newBeats = newBeats.slice(0, newBpb)
      return { ...bar, b: newBeats }
    })

    if (newTotal > newCells.length) {
      newCells = [...newCells, ...Array(newTotal - newCells.length).fill(null).map(() => ({ l: '', b: Array(newBpb).fill(''), r: '' }))]
    } else if (newTotal < newCells.length) {
      newCells = newCells.slice(0, newTotal)
    }

    await fetch(`/api/grilles/${grilleId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: settingsForm.title,
        tempo: settingsForm.tempo || null,
        keySignature: settingsForm.keySignature || null,
        timeSignature: settingsForm.timeSignature,
        barsPerRow: Number(settingsForm.barsPerRow),
        totalBars: newTotal,
        cells: newCells,
        songId: settingsForm.songId ? Number(settingsForm.songId) : null,
      }),
    })
    setSettingsSaving(false)
    setSettingsOpen(false)
    setRowUndo(null)
    setCopiedRow(null)
    setCells(newCells)
    fetchData()
  }

  const openSettings = () => {
    if (!chart) return
    const linkedSongId = (chart as any).songId ? Number((chart as any).songId) : null
    const linkedSong = linkedSongId ? groupSongs.find((s) => s.id === linkedSongId) : null
    setSettingsForm({
      title: chart.title,
      // Si pas de tempo saisi mais un morceau lié avec un BPM → on le reprend
      tempo: ((chart.tempo as string) ?? '') || (linkedSong?.tempo ? String(linkedSong.tempo) : ''),
      keySignature: (chart.keySignature as string) ?? '',
      timeSignature: chart.timeSignature,
      barsPerRow: chart.barsPerRow,
      totalBars: chart.totalBars,
      songId: linkedSongId ? String(linkedSongId) : '',
    })
    setSettingsOpen(true)
  }

  const handleExportPdfResource = async () => {
    if (!chart) return
    setExportPdfMessage('')
    if (!chart.song?.id && !chart.songId) {
      setExportPdfMessage('Liez d’abord cette grille à un morceau dans Paramètres.')
      return
    }

    setExportingPdf(true)
    const res = await fetch(`/api/grilles/${grilleId}/export-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ textSize: gridTextSize }),
    })
    setExportingPdf(false)

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setExportPdfMessage(data.error || 'Impossible de créer le PDF.')
      return
    }
    setExportPdfMessage('PDF ajouté aux ressources du morceau.')
  }

  /* Impression */
  const handlePrint = () => {
    if (!chart) return
    const bpr = chart.barsPerRow
    const bpb = beatsPerBar(chart.timeSignature)
    const markerSize = markerFontSize(gridTextSize)
    const printHeaderH = headerHeight(gridTextSize)
    /** Double barre + les deux points, dessinée sur le bord de la mesure. */
    const repeatBarlineHtml = (side: 'left' | 'right') => {
      const at = (px: number) => `${side}:${px}px;`
      const dot = '<span style="display:block;width:5px;height:5px;border-radius:50%;background:#1e1b4b;"></span>'
      return `<span style="position:absolute;top:0;bottom:0;${at(0)}width:16px;">
        <span style="position:absolute;top:0;bottom:0;${at(0)}width:4px;background:#1e1b4b;"></span>
        <span style="position:absolute;top:0;bottom:0;${at(6)}width:2px;background:#1e1b4b;"></span>
        <span style="position:absolute;top:50%;transform:translateY(-50%);${at(11)}display:flex;flex-direction:column;gap:6px;">${dot}${dot}</span>
      </span>`
    }
    const parsedSounds = parseChartSounds(sons)
    const soundsHtml = parsedSounds
      ? parsedSounds.map((sound) => {
          const label = escapeHtml(sound.label)
          const barLabel = sound.bar ? `<span style="color:#777;">Mesure ${sound.bar} · </span>` : ''
          return `<div style="font-size:12px;color:#555;margin-top:2px;">${barLabel}${label}</div>`
        }).join('')
      : `<span style="font-size:12px;color:#555;">${escapeHtml(sons)}</span>`
    let rowsHtml = ''
    for (let i = 0; i < cells.length; i += bpr) {
      const rowBg = Math.floor(i / bpr) % 2 === 0 ? '#ffffff' : '#f5f5f5'
      let tds = ''
      for (let j = 0; j < bpr; j++) {
        const barIdx = i + j
        const bar = barIdx < cells.length ? cells[barIdx] : { l: '', b: Array(bpb).fill(''), r: '' }
        const barNum = barIdx + 1
        // Textes alignés sur les temps, au-dessus et en dessous de l'accord
        const stripHtml = (field: BeatTextField) => {
          const texts = beatTexts(bar, bpb, field)
          if (!texts.some((t) => t.trim())) return ''
          const color = field === 'n' ? '#3730a3' : '#475569'
          const edge = field === 'n' ? 'border-bottom' : 'border-top'
          return `<div style="display:flex;${edge}:1px solid #eee;">${
            texts.map((t, ti) => `<div style="flex:1;text-align:center;font-size:${Math.round(markerSize * 0.9)}px;font-weight:700;color:${color};padding:1px 2px;${ti < bpb - 1 ? 'border-right:1px solid #d1d5db;' : ''}">${escapeHtml(t)}</div>`).join('')
          }</div>`
        }
        const aboveHtml = stripHtml('n')
        const belowHtml = stripHtml('s')
        const beatsHtml = bar.b.map((beat, bi) =>
          `<div style="flex:1;padding:3px 4px;${bi < bpb - 1 ? 'border-right:1px solid #d1d5db;' : ''}font-size:${gridTextSize}px;font-weight:700;color:#111;min-height:18px;">${escapeHtml(beat || '')}</div>`
        ).join('')
        // Couleur de section si elle est définie (on n'accepte qu'un hex #rrggbb)
        const barBg = typeof bar.c === 'string' && /^#[0-9a-fA-F]{6}$/.test(bar.c) ? bar.c : rowBg
        // Les signes de reprise sont dessinés sur le bord de la mesure (comme sur
        // une partition) ; seules les annotations restent du texte.
        // La barre de reprise passerait par-dessus l'accord du bord : on écarte.
        const inset = [
          isRepeatMarker(bar.l) ? `padding-left:${REPEAT_INSET}px` : '',
          isRepeatMarker(bar.r) ? `padding-right:${REPEAT_INSET}px` : '',
        ].filter(Boolean).join(';')
        // Un marqueur peut porter la reprise ET du texte : on n'imprime ici que
        // le texte, la barre etant dessinee separement.
        const annot = (value: string, align: string) => {
          const text = splitMarker(value).text
          return text
            ? `<span style="font-size:${markerSize}px;font-weight:800;color:#1e1b4b;text-align:${align};">${escapeHtml(text)}</span>`
            : ''
        }
        tds += `<td style="position:relative;border:2px solid #9ca3af;padding:0;width:${(100 / bpr).toFixed(1)}%;vertical-align:top;background:${barBg}">
          ${isRepeatMarker(bar.l) ? repeatBarlineHtml('left') : ''}
          ${isRepeatMarker(bar.r) ? repeatBarlineHtml('right') : ''}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:2px 5px 1px;${inset};border-bottom:1px solid #e5e5e5;min-height:${printHeaderH}px;">
            <span style="font-size:9px;color:#aaa;">${barNum}</span>
            ${annot(bar.l, 'left')}
            <span style="flex:1;"></span>
            ${annot(bar.r, 'right')}
          </div>
          ${aboveHtml ? `<div style="${inset}">${aboveHtml}</div>` : ''}
          <div style="display:flex;${inset}">${beatsHtml}</div>
          ${belowHtml ? `<div style="${inset}">${belowHtml}</div>` : ''}
        </td>`
      }
      rowsHtml += `<tr>${tds}</tr>`
    }
    const pw = window.open('', '_blank', 'width=900,height=1200')
    if (!pw) return
    pw.document.write(`<!DOCTYPE html><html lang="fr"><head>
              <meta charset="UTF-8"><title>${escapeHtml(chart.title)}</title>
      <style>
        *{margin:0;padding:0;box-sizing:border-box}
        body{font-family:Arial,Helvetica,sans-serif;padding:20px;background:white}
        table{width:100%;border-collapse:collapse}
        .actions{margin-bottom:16px;display:flex;gap:8px;justify-content:center}
        .actions button{padding:9px 22px;border-radius:8px;border:none;cursor:pointer;font-size:13px;font-weight:700}
        .btn-print{background:#ea580c;color:white}.btn-close{background:#f3f4f6;color:#374151}
        @media print{.actions{display:none!important}body{padding:8px}}
      </style>
    </head><body>
      <div class="actions">
        <button class="btn-print" onclick="window.print()">🖨️&nbsp; Imprimer</button>
        <button class="btn-close" onclick="window.close()">✕ Fermer</button>
      </div>
      <table>
        <thead>
          <tr>
            <td style="border:1px solid #bbb;padding:8px 12px;background:#fff;">
              <div style="font-size:9px;color:#aaa;text-transform:uppercase;letter-spacing:.05em">Tempo</div>
              <div style="font-size:14px;font-weight:700;">${escapeHtml(chart.tempo || '')}</div>
            </td>
            <td colspan="${bpr - 2}" style="border:1px solid #bbb;padding:8px 12px;text-align:center;background:#fff;">
              <div style="font-size:18px;font-weight:800;">${escapeHtml(chart.title)}</div>
              ${chart.keySignature ? `<div style="font-size:11px;color:#666;margin-top:2px;">${escapeHtml(chart.keySignature)}</div>` : ''}
            </td>
            <td style="border:1px solid #bbb;padding:8px 12px;text-align:right;background:#fff;">
              <div style="font-size:9px;color:#aaa;text-transform:uppercase;letter-spacing:.05em">Mesure</div>
              <div style="font-size:14px;font-weight:700;">${escapeHtml(chart.timeSignature)}</div>
            </td>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="${bpr}" style="border:1px solid #bbb;padding:8px 12px;background:#fff;">
              <div style="font-size:11px;font-weight:700;color:#333;">SONS :</div>
              ${soundsHtml || '<div style="font-size:12px;color:#999;margin-top:2px;">Aucun son associé.</div>'}
            </td>
          </tr>
        </tfoot>
      </table>
    </body></html>`)
    pw.document.close()
  }

  if (loading) return <div className="text-gray-500">Chargement...</div>
  if (!chart) return <div className="text-gray-500">Grille introuvable.</div>

  const bpr = chart.barsPerRow
  // Mesures plus hautes en plein écran (lecture sur tablette / pupitre)
  const barHpx = isFullscreen ? 104 : 72
  const barH = `${barHpx}px`
  // La bandelette grandit avec la taille de texte, pour que les annotations y tiennent.
  const headerH = headerHeight(gridTextSize)
  const bpb = beatsPerBar(chart.timeSignature)
  const parsedSounds = parseChartSounds(sons)
  const currentSongId = chart.song?.id ?? chart.songId ?? null
  const sourceSongId = searchParams.get('songId') || (currentSongId ? String(currentSongId) : '')
  const fromRepertoire = searchParams.get('from') === 'repertoire'
  const repertoireReturnHref = `/groupes/${groupId}/morceaux${sourceSongId ? `#song-${sourceSongId}` : ''}`
  const backHref = fromRepertoire ? repertoireReturnHref : `/groupes/${groupId}/grilles`
  const backLabel = fromRepertoire ? '← Retour au titre du répertoire' : '← Retour aux grilles'

  const rows: number[][] = []
  for (let i = 0; i < cells.length; i += bpr) {
    const row: number[] = []
    for (let j = 0; j < bpr; j++) row.push(i + j)
    rows.push(row)
  }

  return (
    <div className="pb-48 lg:pb-32">
      {/* Tout l'habillage est masqué en plein écran : il ne reste que la grille */}
      {!isFullscreen && (<>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-gray-500 mb-2 flex-wrap">
        <Link href="/groupes" className="hover:text-indigo-600">Mes groupes</Link>
        <span>/</span>
        <Link href={`/groupes/${groupId}`} className="hover:text-indigo-600">{groupName}</Link>
        <span>/</span>
        <Link href={fromRepertoire ? repertoireReturnHref : `/groupes/${groupId}/grilles`} className="hover:text-indigo-600">
          {fromRepertoire ? 'Répertoire' : 'Grilles'}
        </Link>
        <span>/</span>
        <span className="text-gray-900 truncate max-w-[160px]">{chart.title}</span>
      </div>

      {/* Header */}
      <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between lg:block">
              <div className="min-w-0">
                <h1 className="text-xl font-bold leading-tight text-gray-900 sm:text-2xl">{chart.title}</h1>
                {chart.song && (
                  <p className="mt-1 truncate text-sm font-medium text-indigo-700">
                    ↳ {(chart.song as any).title}
                  </p>
                )}
              </div>
              <span className={`min-h-5 text-xs font-semibold transition-opacity sm:pt-1 lg:hidden ${saving ? 'text-orange-500 opacity-100' : savedAt ? 'text-green-600 opacity-100' : 'opacity-0'}`}>
                {saving ? '💾 Sauvegarde...' : '✓ Sauvegardé'}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 min-[520px]:grid-cols-4 sm:flex sm:flex-wrap">
              <div className="rounded-xl border border-orange-100 bg-orange-50 px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-orange-400">Tempo</div>
                <div className="text-sm font-bold text-orange-800">{chart.tempo || '—'}</div>
              </div>
              <div className="rounded-xl border border-amber-100 bg-amber-50 px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-amber-400">Tonalité</div>
                <div className="truncate text-sm font-bold text-amber-800">{chart.keySignature || '—'}</div>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-gray-400">Mesure</div>
                <div className="text-sm font-bold text-gray-800">{chart.timeSignature}</div>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-gray-400">Structure</div>
                <div className="text-sm font-bold text-gray-800">{chart.totalBars} · {bpr}/ligne</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end lg:max-w-[520px]">
          <Link
            href={backHref}
            className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 sm:col-span-1"
          >
            {backLabel}
          </Link>
          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            title="Afficher la grille en plein écran (lecture)"
            className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
          >
            ⛶ Plein écran
          </button>
          <button
            type="button"
            onClick={() => setCondensed((v) => !v)}
            title={condensed
              ? 'Revenir à la grille complète (rien n’a été modifié)'
              : 'Replier les sections identiques en renvois numérotés (affichage seulement)'}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
              condensed
                ? 'border-indigo-300 bg-indigo-600 text-white hover:bg-indigo-700'
                : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
            }`}
          >
            {condensed ? '↩ Grille complète' : '🗜 Condenser'}
          </button>
          <div className="flex items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white">
            <button
              type="button"
              onClick={() => updateGridTextSize(-1)}
              disabled={gridTextSize <= MIN_GRID_TEXT_SIZE}
              title="Réduire la taille du texte des cases"
              className="flex h-9 flex-1 items-center justify-center px-3 text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 sm:w-9 sm:flex-none sm:px-0"
            >
              A
            </button>
            <span className="h-5 w-px bg-gray-200" />
            <button
              type="button"
              onClick={() => updateGridTextSize(1)}
              disabled={gridTextSize >= MAX_GRID_TEXT_SIZE}
              title="Augmenter la taille du texte des cases"
              className="flex h-9 flex-1 items-center justify-center px-3 text-base font-black text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 sm:w-9 sm:flex-none sm:px-0"
            >
              A
            </button>
          </div>
          <span className={`hidden text-xs font-semibold transition-opacity lg:inline-flex lg:items-center ${saving ? 'text-orange-500 opacity-100' : savedAt ? 'text-green-600 opacity-100' : 'opacity-0'}`}>
            {saving ? '💾 Sauvegarde...' : '✓ Sauvegardé'}
          </span>
          <div className="relative flex items-center justify-center">
            <VoiceRecorder groupId={groupId} songId={currentSongId} songTitle={chart.song?.title || null} contextTitle={chart.title} source="GRID" compact />
          </div>
          <button onClick={handlePrint}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50">
            🖨️ Imprimer
          </button>
          <a
            href={`/api/grilles/${grilleId}/export-pdf?textSize=${gridTextSize}`}
            download
            title="Télécharger la grille en PDF"
            className="flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50"
          >
            ⬇ PDF
          </a>
          {canEditGrid && (
            <button
              type="button"
              onClick={handleExportPdfResource}
              disabled={exportingPdf}
              title={chart.song?.id || chart.songId ? 'Créer un PDF et l’ajouter aux ressources du morceau lié' : 'Liez cette grille à un morceau dans Paramètres'}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exportingPdf ? 'Création...' : '📄 PDF ressource'}
            </button>
          )}
          <Link
            href={`/outils/transposition?chartId=${chart.id}&groupId=${groupId}`}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-100"
          >
            🎼 Transposer
          </Link>
          {canEditGrid && (
            <button onClick={openSettings}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              Paramètres
            </button>
          )}
          </div>
        </div>
      </div>

      {exportPdfMessage && (
        <div className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium ${exportPdfMessage.includes('ajouté') ? 'border-emerald-100 bg-emerald-50 text-emerald-800' : 'border-amber-100 bg-amber-50 text-amber-800'}`}>
          {exportPdfMessage}
        </div>
      )}

      {readOnlyTestAccount && (
        <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          Compte TESTEUR : cette grille est une démonstration en lecture seule. Les accords, repères et sons ne peuvent pas être modifiés.
        </div>
      )}
      </>)}

      {/* Barre flottante du mode plein écran */}
      {isFullscreen && (
        <div className="fixed inset-x-0 top-0 z-[60] flex items-center gap-2 border-b border-gray-200 bg-white/95 px-3 py-2 backdrop-blur">
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-gray-900">{chart.title}</span>
          <button
            type="button"
            onClick={() => updateGridTextSize(-1)}
            disabled={gridTextSize <= MIN_GRID_TEXT_SIZE}
            title="Réduire le texte"
            className="h-9 w-9 rounded-lg border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40"
          >A</button>
          <button
            type="button"
            onClick={() => updateGridTextSize(1)}
            disabled={gridTextSize >= MAX_GRID_TEXT_SIZE}
            title="Agrandir le texte"
            className="h-9 w-9 rounded-lg border border-gray-200 text-base font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40"
          >A</button>
          <button
            type="button"
            onClick={() => setCondensed((v) => !v)}
            title={condensed ? 'Revenir à la grille complète' : 'Replier les sections identiques'}
            className={`h-9 rounded-lg border px-3 text-xs font-semibold ${
              condensed
                ? 'border-indigo-300 bg-indigo-600 text-white hover:bg-indigo-700'
                : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >{condensed ? '↩ Complète' : '🗜 Condenser'}</button>
          <button
            type="button"
            onClick={() => setIsFullscreen(false)}
            title="Quitter le plein écran (Échap)"
            className="h-9 rounded-lg border border-gray-300 bg-gray-100 px-3 text-sm font-semibold text-gray-700 hover:bg-gray-200"
          >✕ Quitter</button>
        </div>
      )}

      {/* Ligne copiée : où la coller */}
      {copiedRow && !isFullscreen && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5">
          <span className="text-sm text-blue-900">
            <strong>Ligne {copiedRow.rowIdx + 1} copiée</strong> — cliquez sur ⤵ dans la ligne où la coller.
          </span>
          <button
            type="button"
            onClick={() => setCopiedRow(null)}
            className="ml-auto text-xs font-medium text-blue-600 hover:text-blue-800"
          >
            Abandonner la copie
          </button>
        </div>
      )}

      {/* Retour en arrière après une suppression ou un collage de ligne */}
      {rowUndo && !isFullscreen && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <span className="text-sm text-amber-900">{rowUndo.label}.</span>
          <button
            type="button"
            onClick={undoRowAction}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100"
          >
            ↩ Annuler
          </button>
          <button
            type="button"
            onClick={() => setRowUndo(null)}
            className="ml-auto text-xs font-medium text-amber-600 hover:text-amber-800"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Grid */}
      <div className={isFullscreen
        ? 'fixed inset-0 z-50 overflow-auto bg-white px-2 pb-4 pt-14 sm:px-4'
        : 'mb-4 overflow-x-auto rounded-xl border border-gray-300 bg-white'}>
        {condensed ? (
        <div className="p-3">
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Affichage condensé : vos mesures ne sont pas modifiées. Le bouton « Grille complète » rétablit la grille d’origine.
          </p>
          <GrilleCondensed
            cells={cells} bpr={bpr} bpb={bpb} fontSize={gridTextSize}
            barHeight={isFullscreen ? 96 : 72}
          />
        </div>
        ) : (
        <table className="min-w-[720px] border-collapse sm:w-full sm:min-w-0">
          <tbody>
            {rows.map((row, rowIdx) => (
              <tr key={rowIdx} className={rowIdx % 2 === 0 ? 'bg-white' : 'bg-gray-50/80'}>
                {/* Gouttière d'édition : repère de ligne + suppression de la ligne entière */}
                {gridEditable && (
                  <td
                    className={`border border-gray-200 p-0 align-middle ${
                      copiedRow?.rowIdx === rowIdx ? 'bg-blue-50' : 'bg-gray-50'
                    }`}
                    style={{ width: '34px' }}
                  >
                    <div className="flex flex-col items-center justify-center gap-0.5 py-1">
                      <span className={`select-none text-[9px] font-bold ${
                        copiedRow?.rowIdx === rowIdx ? 'text-blue-500' : 'text-gray-400'
                      }`}>L{rowIdx + 1}</span>
                      <button
                        type="button"
                        onClick={() => copyRow(rowIdx)}
                        title={`Copier toute la ligne ${rowIdx + 1} (mesures ${rowIdx * bpr + 1} à ${Math.min((rowIdx + 1) * bpr, cells.length)})`}
                        className="rounded px-1 py-0.5 text-[12px] leading-none text-gray-300 transition-colors hover:bg-blue-50 hover:text-blue-600"
                      >
                        📋
                      </button>
                      {copiedRow && copiedRow.rowIdx !== rowIdx && (
                        <button
                          type="button"
                          onClick={() => pasteRow(rowIdx)}
                          title={`Coller la ligne ${copiedRow.rowIdx + 1} ici, à la place de la ligne ${rowIdx + 1}`}
                          className="rounded bg-blue-100 px-1 py-0.5 text-[12px] font-bold leading-none text-blue-700 transition-colors hover:bg-blue-200"
                        >
                          ⤵
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => insertRow(rowIdx, false)}
                        title={`Insérer une ligne vide au-dessus de la ligne ${rowIdx + 1}`}
                        className="rounded px-1 py-0.5 text-[10px] font-bold leading-none text-gray-300 transition-colors hover:bg-green-50 hover:text-green-600"
                      >
                        +↑
                      </button>
                      <button
                        type="button"
                        onClick={() => insertRow(rowIdx, true)}
                        title={`Insérer une ligne vide sous la ligne ${rowIdx + 1}`}
                        className="rounded px-1 py-0.5 text-[10px] font-bold leading-none text-gray-300 transition-colors hover:bg-green-50 hover:text-green-600"
                      >
                        +↓
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRow(rowIdx)}
                        title={`Supprimer la ligne ${rowIdx + 1} (mesures ${rowIdx * bpr + 1} à ${Math.min((rowIdx + 1) * bpr, cells.length)}) — les mesures suivantes remontent`}
                        className="rounded px-1 py-0.5 text-[12px] leading-none text-gray-300 transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        🗑
                      </button>
                    </div>
                  </td>
                )}
                {row.map((barIdx) => {
                  // Toute la ligne réserve une bande dès qu'une mesure en porte
                  // une, sinon les temps ne seraient plus alignés entre eux.
                  const rowAbove = row.some((k) => k < cells.length && hasBeatTexts(cells[k], 'n'))
                  const rowBelow = row.some((k) => k < cells.length && hasBeatTexts(cells[k], 's'))
                  const stripsH = (rowAbove ? beatTextHeight(gridTextSize) : 0)
                    + (rowBelow ? beatTextHeight(gridTextSize) : 0)
                  const isValidBar = barIdx < cells.length
                  if (!isValidBar) return (
                    <td key={barIdx} className={`${BAR_BORDER} bg-gray-50/30`}
                      style={{ width: `${(100 / bpr).toFixed(1)}%`, height: barH }} />
                  )
                  const bar = cells[barIdx]
                  const isActiveBar = active?.bar === barIdx
                  const isCopiedBar = copiedFromIdx === barIdx

                  return (
                    <td
                      key={barIdx}
                      className={`relative border-2 transition-colors ${
                        isActiveBar ? 'border-orange-300' :
                        isCopiedBar ? 'border-blue-400 bg-blue-50/30' :
                        'border-gray-400'
                      }`}
                      style={{
                        width: `${(100 / bpr).toFixed(1)}%`, height: barH, padding: 0, verticalAlign: 'top',
                        // Couleur de section (couplet, refrain, pont…) choisie par l'utilisateur
                        ...(bar.c ? { backgroundColor: bar.c } : {}),
                      }}
                    >
                      {/* Barres de reprise, dessinées sur les bords de la mesure */}
                      {isRepeatMarker(bar.l) && <RepeatBarline side="left" />}
                      {isRepeatMarker(bar.r) && <RepeatBarline side="right" />}

                      {/* ── Bandelette supérieure : numéro + annotations ── */}
                      <div
                        className="flex items-center border-b border-gray-100 px-1.5 gap-1.5"
                        style={{ height: `${headerH}px`, ...repeatInsets(bar) }}
                      >
                        {/* Numéro de mesure */}
                        <span className="text-[9px] text-gray-300 font-medium leading-none flex-shrink-0 select-none">
                          {barIdx + 1}
                        </span>

                        {/* Marqueur gauche */}
                        <div
                          onClick={() => gridEditable && openTarget({ bar: barIdx, type: 'left' })}
                          className={`flex items-center flex-shrink-0 rounded px-0.5 transition-colors leading-none
                            ${gridEditable ? 'cursor-pointer hover:bg-indigo-50' : ''}
                            ${isActiveBar && active?.type === 'left' ? 'bg-orange-100 ring-1 ring-orange-300' : ''}
                          `}
                          style={{ minWidth: '20px' }}
                          title={gridEditable ? 'Cliquer pour ajouter un symbole de début' : undefined}
                        >
                          {/* Un marqueur porte la reprise ET du texte. On n'affiche
                              ici que le texte : la reprise, elle, est la grande barre
                              dessinée sur le bord — pas de petit symbole en doublon. */}
                          <MarkerContent value={bar.l} side="left" fontSize={gridTextSize} />
                          {!bar.l && gridEditable && (
                            <span className="text-[8px] text-gray-200 select-none">+</span>
                          )}
                        </div>

                        <div className="flex-1" />

                        {/* Marqueur droit */}
                        <div
                          onClick={() => gridEditable && openTarget({ bar: barIdx, type: 'right' })}
                          className={`flex items-center justify-end flex-shrink-0 rounded px-0.5 transition-colors leading-none
                            ${gridEditable ? 'cursor-pointer hover:bg-indigo-50' : ''}
                            ${isActiveBar && active?.type === 'right' ? 'bg-orange-100 ring-1 ring-orange-300' : ''}
                          `}
                          style={{ minWidth: '20px' }}
                          title={gridEditable ? 'Cliquer pour ajouter un symbole de fin' : undefined}
                        >
                          <MarkerContent value={bar.r} side="right" fontSize={gridTextSize} />
                          {!bar.r && gridEditable && (
                            <span className="text-[8px] text-gray-200 select-none">+</span>
                          )}
                        </div>
                      </div>

                      {/* ── Zones de temps ── */}
                      {rowAbove && <BeatTextStrip bar={bar} bpb={bpb} fontSize={gridTextSize} field="n" />}

                      <div
                        className="flex"
                        style={{ height: `${Math.max(24, barHpx - headerH - stripsH)}px`, ...repeatInsets(bar) }}
                      >
                        {Array.from({ length: bpb }).map((_, beatIdx) => {
                          const isActiveBeat = isActiveBar && active?.type === 'beat' && (active as any).beat === beatIdx
                          return (
                            <div
                              key={beatIdx}
                              onClick={() => gridEditable && openTarget({ bar: barIdx, type: 'beat', beat: beatIdx })}
                              className={`
                                flex-1 flex items-center justify-center relative min-w-0
                                ${beatIdx < bpb - 1 ? BEAT_BORDER : ''}
                                ${gridEditable ? 'cursor-pointer hover:bg-orange-50/60' : ''}
                                ${isActiveBeat ? 'bg-orange-50/80 ring-2 ring-inset ring-orange-400' : ''}
                                transition-colors
                              `}
                            >
                              <BeatContent content={bar.b[beatIdx] || ''} fontSize={gridTextSize} />
                            </div>
                          )
                        })}
                      </div>

                      {rowBelow && <BeatTextStrip bar={bar} bpb={bpb} fontSize={gridTextSize} field="s" />}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </div>

      {/* SONS footer */}
      {!isFullscreen && (
      <div className="rounded-xl border border-gray-200 bg-white p-4 mb-4">
        <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider block mb-2">SONS :</label>
        {parsedSounds && parsedSounds.length > 0 ? (
            <div className="space-y-2">
              {parsedSounds.map((sound, index) => (
                <div key={`${sound.label}-${index}`} className="flex flex-col gap-1 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-sm text-gray-700 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="font-medium text-gray-900 truncate">{sound.label}</div>
                    {sound.bar && <div className="text-xs text-gray-500">Repère mesure {sound.bar}</div>}
                  </div>
                  {sound.url && !sound.url.includes('/uploads/test/') && (
                    <audio controls src={sound.url} className="h-8 max-w-full sm:w-64" />
                  )}
                  {sound.url?.includes('/uploads/test/') && (
                    <span className="text-xs font-medium text-gray-400">Exemple de démonstration</span>
                  )}
                </div>
              ))}
            </div>
        ) : canEditGrid ? (
          <textarea
            value={sons}
            onChange={(e) => handleSonsChange(e.target.value)}
            placeholder={ph('groupes_id_grilles_grilleid_1')}
            rows={2}
            className="w-full text-sm text-gray-700 placeholder:text-gray-300 resize-none focus:outline-none bg-transparent"
          />
        ) : !sons.trim() ? (
          <p className="text-sm text-gray-400">Aucun son associé.</p>
        ) : (
          <p className="whitespace-pre-wrap text-sm text-gray-700">{sons}</p>
        )}
      </div>
      )}

      {/* ── Palette sticky ── */}
      {gridEditable && active !== null && (
        <div className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t-2 border-orange-200 shadow-2xl">
          <div className="max-w-6xl mx-auto px-3 py-2">

            {/* Indicateur + champ + contrôles */}
            <div className="flex items-center gap-2 mb-2">
              <div className="flex-shrink-0 flex items-center gap-1">
                <span className="w-7 h-7 rounded-full bg-orange-100 flex items-center justify-center text-xs font-bold text-orange-700">
                  {active.bar + 1}
                </span>
                <span className="text-[10px] text-gray-400 font-medium">
                  {active.type === 'left' ? 'début' : active.type === 'right' ? 'fin' : `t${(active as any).beat + 1}`}
                </span>
              </div>
              <input
                ref={inputRef}
                type="text"
                value={inputVal}
                onChange={(e) => applyValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  active.type === 'left' ? ph('grille_symbol_left') :
                  active.type === 'right' ? ph('grille_symbol_right') :
                  ph('grille_symbol_default')
                }
                className="flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-orange-300 font-mono"
              />
              {active.type === 'beat' && (
                <button onClick={backspaceLast} title="Effacer dernier token"
                  className="flex-shrink-0 w-8 h-8 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center text-gray-500 hover:bg-red-50 hover:text-red-500 hover:border-red-200 transition-colors text-sm">
                  ⌫
                </button>
              )}
              <button onClick={() => applyValue('')} title="Effacer"
                className="flex-shrink-0 w-8 h-8 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center text-gray-400 hover:bg-red-50 hover:text-red-600 transition-colors text-xs font-bold">
                ✕
              </button>
              <button onClick={closeCell} title="Fermer"
                className="flex-shrink-0 w-8 h-8 rounded-full border border-gray-200 bg-gray-100 flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors text-xs">
                ↓
              </button>
            </div>

            {/* ── Couleur de fond de la mesure (repérer couplet, refrain, pont…) ── */}
            <div className="mb-2 flex items-center gap-2 overflow-x-auto">
              <span className="text-[10px] font-semibold text-gray-400 w-14 flex-shrink-0">Couleur</span>
              <div className="flex gap-1 flex-shrink-0">
                {BAR_COLORS.map((col) => {
                  const isCurrent = (cells[active.bar]?.c || '') === col.val
                  return (
                    <button
                      key={col.label}
                      onClick={() => setBarColor(col.val)}
                      title={col.val ? col.label : 'Aucune couleur'}
                      className={`h-7 w-7 flex-shrink-0 rounded-md border flex items-center justify-center transition-all ${
                        isCurrent ? 'border-orange-400 ring-2 ring-orange-200' : 'border-gray-300 hover:border-gray-500'
                      } ${col.val ? '' : 'bg-white'}`}
                      style={col.val ? { backgroundColor: col.val } : undefined}
                    >
                      {!col.val && <span className="text-[11px] font-bold text-gray-400">∅</span>}
                    </button>
                  )
                })}
              </div>
              <label className="flex flex-shrink-0 items-center gap-1 whitespace-nowrap text-[10px] font-medium text-gray-500">
                <input
                  type="checkbox"
                  checked={colorWholeRow}
                  onChange={(e) => setColorWholeRow(e.target.checked)}
                  className="rounded border-gray-300 text-orange-500 focus:ring-orange-400"
                />
                toute la ligne
              </label>
            </div>

            {/* ── Palette pour temps (accords) ── */}
            {active.type === 'beat' && (
              <div className="overflow-x-auto">
                <div className="min-w-max space-y-1.5 pb-1">
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] font-semibold text-gray-400 w-14 flex-shrink-0">Racines</span>
                    <div className="flex gap-1">
                      {ROOT_NOTES.map((r) => (
                        <button key={r} onClick={() => appendRoot(r)}
                          className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-800 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 transition-colors min-w-[30px]">
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] font-semibold text-gray-400 w-14 flex-shrink-0">Qualités</span>
                    <div className="flex flex-wrap gap-1">
                      {QUALITIES.map((q) => (
                        <button key={q.label} onClick={() => appendQuality(q.val)} title={q.title}
                          className={`rounded-md border px-2 py-1 text-xs font-semibold transition-colors min-w-[30px] ${
                            q.val === '' ? 'border-gray-300 bg-gray-100 text-gray-400 hover:bg-gray-200' :
                            'border-blue-100 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:border-blue-300'
                          }`}>
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] font-semibold text-gray-400 w-14 flex-shrink-0">Symboles</span>
                    <div className="flex flex-wrap gap-1">
                      {BEAT_SYMBOLS.map((s) => (
                        <button key={s.label} onClick={() => appendBeatSym(s.val)} title={s.title}
                          className="rounded-md border border-orange-100 bg-orange-50 px-2 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100 hover:border-orange-300 transition-colors min-w-[30px]">
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Textes propres à ce temps, de part et d'autre de l'accord */}
                  {([
                    { field: 'n' as BeatTextField, label: 'Au-dessus', ph: 'Texte au-dessus de l’accord (Solo, cresc.…)' },
                    { field: 's' as BeatTextField, label: 'En dessous', ph: 'Texte sous l’accord (doigté, parole, nuance…)' },
                  ]).map(({ field, label, ph: placeholder }) => (
                    <div key={field} className="flex items-center gap-1 pt-1">
                      <span className="w-14 flex-shrink-0 text-[10px] font-semibold text-gray-400">{label}</span>
                      <input
                        type="text"
                        value={cells[active.bar]
                          ? beatTexts(cells[active.bar], bpb, field)[(active as any).beat] || ''
                          : ''}
                        onChange={(e) => setBeatText(e.target.value, field)}
                        placeholder={placeholder}
                        className="min-w-[220px] flex-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs focus:border-indigo-300 focus:outline-none focus:ring-1 focus:ring-indigo-300"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── Palette pour marqueur gauche ── */}
            {active.type === 'left' && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-semibold text-gray-400">Début de mesure :</span>
                {LEFT_MARKERS.map((m) => {
                  const isRepeatSymbol = m.val === '||:' || m.val === ':||' || m.val === ':|:'
                  return (
                    <button
                      key={m.val}
                      onClick={() => applyValue(
                        isRepeatSymbol ? toggleMarkerRepeat(inputVal, m.val) : setMarkerText(inputVal, m.val),
                      )}
                      title={m.title}
                      className={`rounded-md border px-3 py-1 font-black transition-colors
                        ${(isRepeatSymbol ? splitMarker(inputVal).repeat === m.val : splitMarker(inputVal).text === m.val)
                          ? 'border-indigo-400 bg-indigo-100 text-indigo-700'
                          : 'border-indigo-100 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 hover:border-indigo-300'
                        } ${isRepeatSymbol ? 'text-sm' : 'text-xs'}`}
                      style={isRepeatSymbol ? { fontFamily: '"Courier New", Courier, monospace', letterSpacing: '-2px' } : undefined}>
                      {m.label}
                    </button>
                  )
                })}
                {inputVal && (
                  <button onClick={() => applyValue('')}
                    className="rounded-md border border-red-100 bg-red-50 px-3 py-1 text-xs font-semibold text-red-600 hover:bg-red-100 transition-colors">
                    ✕ Supprimer
                  </button>
                )}
              </div>
            )}

            {/* ── Palette pour marqueur droit ── */}
            {active.type === 'right' && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-semibold text-gray-400">Fin de mesure :</span>
                {RIGHT_MARKERS.map((m) => {
                  const isRepeatSymbol = m.val === '||:' || m.val === ':||' || m.val === ':|:'
                  return (
                    <button
                      key={m.val}
                      onClick={() => applyValue(
                        isRepeatSymbol ? toggleMarkerRepeat(inputVal, m.val) : setMarkerText(inputVal, m.val),
                      )}
                      title={m.title}
                      className={`rounded-md border px-3 py-1 font-semibold transition-colors
                        ${(isRepeatSymbol ? splitMarker(inputVal).repeat === m.val : splitMarker(inputVal).text === m.val)
                          ? 'border-indigo-400 bg-indigo-100 text-indigo-700 font-black'
                          : 'border-indigo-100 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 hover:border-indigo-300'
                        } ${isRepeatSymbol ? 'text-sm font-black' : 'text-xs'}`}
                      style={isRepeatSymbol ? { fontFamily: '"Courier New", Courier, monospace', letterSpacing: '-2px' } : undefined}>
                      {m.label}
                    </button>
                  )
                })}
                {inputVal && (
                  <button onClick={() => applyValue('')}
                    className="rounded-md border border-red-100 bg-red-50 px-3 py-1 text-xs font-semibold text-red-600 hover:bg-red-100 transition-colors">
                    ✕ Supprimer
                  </button>
                )}
              </div>
            )}

            {/* ── Copier / Coller ── */}
            <div className="flex items-center gap-2 mt-1.5 pt-1.5 border-t border-gray-100">
              <button
                onClick={copyCurrentBar}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition-all ${
                  copyFeedback
                    ? 'border-blue-300 bg-blue-100 text-blue-700'
                    : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700'
                }`}
                title="Copier cette mesure (Ctrl+C)">
                {copyFeedback ? '✓ Copié !' : '📋 Copier la mesure'}
              </button>
              {copiedBar && (
                <button
                  onClick={pasteToCurrentBar}
                  className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 hover:border-blue-300 transition-colors"
                  title="Coller ici (Ctrl+V)">
                  📋 Coller
                  {copiedFromIdx !== null && copiedFromIdx !== active.bar && (
                    <span className="text-blue-400 font-normal">mesure {copiedFromIdx + 1}</span>
                  )}
                </button>
              )}
              {active.type === 'beat' && (
                <div className="ml-auto flex items-center gap-1">
                  <button
                    onClick={() => {
                      if (active.type !== 'beat') return
                      if (active.beat > 0) openTarget({ bar: active.bar, type: 'beat', beat: active.beat - 1 })
                      else if (active.bar > 0) openTarget({ bar: active.bar - 1, type: 'beat', beat: bpb - 1 })
                    }}
                    disabled={active.bar === 0 && (active as any).beat === 0}
                    className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] text-gray-500 hover:bg-gray-100 disabled:opacity-30 transition-colors">
                    ← Préc
                  </button>
                  <button
                    onClick={() => {
                      if (active.type !== 'beat') return
                      if (active.beat < bpb - 1) openTarget({ bar: active.bar, type: 'beat', beat: active.beat + 1 })
                      else if (active.bar < cells.length - 1) openTarget({ bar: active.bar + 1, type: 'beat', beat: 0 })
                    }}
                    disabled={active.bar === cells.length - 1 && (active as any).beat === bpb - 1}
                    className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] text-gray-500 hover:bg-gray-100 disabled:opacity-30 transition-colors">
                    Suiv →
                  </button>
                </div>
              )}
            </div>
            {active.type === 'beat' && (
              <p className="text-[10px] text-gray-400 mt-0.5">Tab → temps suivant · Maj+Tab ← précédent · Ctrl+C copier · Ctrl+V coller</p>
            )}
          </div>
        </div>
      )}

      {/* Settings modal */}
      <Modal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} title="Paramètres de la grille" size="lg">
        <form onSubmit={handleSettingsSave} className="space-y-4">
          <div>
            <label className="form-label">Titre <span className="text-red-500">*</span></label>
            <input type="text" required value={settingsForm.title}
              onChange={(e) => setSettingsForm({ ...settingsForm, title: e.target.value })}
              className="form-input" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="form-label">Tempo</label>
              <input type="text" value={settingsForm.tempo}
                onChange={(e) => setSettingsForm({ ...settingsForm, tempo: e.target.value })}
                className="form-input" placeholder={ph('groupes_id_grilles_grilleid_2')} />
            </div>
            <div>
              <label className="form-label">Tonalité</label>
              <input type="text" value={settingsForm.keySignature}
                onChange={(e) => setSettingsForm({ ...settingsForm, keySignature: e.target.value })}
                className="form-input" placeholder={ph('groupes_id_grilles_grilleid_3')} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="form-label">Mesure</label>
              <select value={settingsForm.timeSignature}
                onChange={(e) => setSettingsForm({ ...settingsForm, timeSignature: e.target.value })}
                className="form-input">
                {TIME_SIGS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="form-label">Mesures/ligne</label>
              <select value={settingsForm.barsPerRow}
                onChange={(e) => setSettingsForm({ ...settingsForm, barsPerRow: Number(e.target.value) })}
                className="form-input">
                {BARS_PER_ROW_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div>
              <label className="form-label">Nb mesures</label>
              <input
                type="number"
                min={1}
                max={MAX_BARS}
                value={settingsForm.totalBars}
                onChange={(e) => setSettingsForm({ ...settingsForm, totalBars: Number(e.target.value) })}
                className="form-input"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {TOTAL_BARS_OPTIONS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSettingsForm({ ...settingsForm, totalBars: n })}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      Number(settingsForm.totalBars) === n
                        ? 'border-orange-300 bg-orange-50 text-orange-700'
                        : 'border-gray-200 text-gray-500 hover:border-orange-300 hover:text-orange-600'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-gray-400">Saisissez librement le nombre de mesures (jusqu&apos;à {MAX_BARS}).</p>
            </div>
          </div>
          {groupSongs.length > 0 && (
            <div>
              <label className="form-label">Lier à un morceau <span className="text-gray-400 font-normal">(optionnel)</span></label>
              <select value={settingsForm.songId}
                onChange={(e) => {
                  const val = e.target.value
                  const s = groupSongs.find((x) => String(x.id) === val)
                  // Pré-remplit le BPM depuis le morceau si le champ tempo est vide
                  setSettingsForm((f) => ({ ...f, songId: val, tempo: s?.tempo && !f.tempo.trim() ? String(s.tempo) : f.tempo }))
                }}
                className="form-input">
                <option value="">— Aucun —</option>
                {groupSongs.map((s) => <option key={s.id} value={s.id}>{s.title}{s.artist ? ` — ${s.artist}` : ''}</option>)}
              </select>
              <p className="text-xs text-gray-400 mt-1">Le tempo (BPM) du morceau est repris automatiquement si le champ Tempo est vide.</p>
            </div>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSettingsOpen(false)}>Annuler</Button>
            <Button type="submit" disabled={settingsSaving}>{settingsSaving ? 'Enregistrement...' : 'Enregistrer'}</Button>
          </div>
        </form>
      </Modal>
      <FloatingAudioPlayer groupId={groupId} currentSongId={currentSongId} />
    </div>
  )
}
