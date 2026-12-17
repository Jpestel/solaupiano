import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { jsPDF } from 'jspdf'
import fs from 'fs'
import path from 'path'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { coChefCanDo } from '@/lib/permissions'
import { getGroupStorageInfo } from '@/lib/storage'

type BarData = { l: string; b: string[]; r: string; c?: string; n?: string[]; s?: string[] }

/** Couleur de fond de mesure : on n'accepte qu'un hex #rrggbb. */
function safeBarColor(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined
}
type ChartSound = { bar?: number; label: string; url?: string }

function beatsPerBar(timeSig: string): number {
  const map: Record<string, number> = {
    '4/4': 4,
    '3/4': 3,
    '6/8': 2,
    '2/4': 2,
    '5/4': 5,
    '12/8': 4,
    '2/2': 2,
  }
  return map[timeSig] ?? 4
}

function normalizeCells(raw: unknown, totalBars: number, bpb: number): BarData[] {
  const src = Array.isArray(raw) ? raw : []
  const result: BarData[] = []

  for (let i = 0; i < totalBars; i++) {
    const item = src[i]

    if (item && typeof item === 'object' && !Array.isArray(item) && 'b' in item) {
      const bar = item as any
      const beats = (Array.isArray(bar.b) ? bar.b : []).map((v: any) => typeof v === 'string' ? v : '')
      result.push({
        l: typeof bar.l === 'string' ? bar.l : '',
        b: beats.length < bpb ? [...beats, ...Array(bpb - beats.length).fill('')] : beats.slice(0, bpb),
        r: typeof bar.r === 'string' ? bar.r : '',
        c: safeBarColor(bar.c),
        // Textes poses au-dessus (n) et en dessous (s) de chaque temps
        n: Array.isArray(bar.n) ? bar.n.map((v: any) => (typeof v === 'string' ? v : '')) : undefined,
        s: Array.isArray(bar.s) ? bar.s.map((v: any) => (typeof v === 'string' ? v : '')) : undefined,
      })
    } else if (item && typeof item === 'object' && !Array.isArray(item) && 'chord' in item) {
      const legacy = item as any
      const beats = Array(bpb).fill('')
      beats[0] = typeof legacy.chord === 'string' ? legacy.chord : ''
      result.push({ l: typeof legacy.section === 'string' ? legacy.section : '', b: beats, r: '' })
    } else if (Array.isArray(item)) {
      const beats = item.map((v: any) => typeof v === 'string' ? v : '')
      result.push({ l: '', b: beats.length < bpb ? [...beats, ...Array(bpb - beats.length).fill('')] : beats.slice(0, bpb), r: '' })
    } else if (typeof item === 'string') {
      const beats = Array(bpb).fill('')
      beats[0] = item
      result.push({ l: '', b: beats, r: '' })
    } else {
      result.push({ l: '', b: Array(bpb).fill(''), r: '' })
    }
  }

  return result
}

function parseChartSounds(value: string | null): ChartSound[] {
  const trimmed = value?.trim()
  if (!trimmed) return []

  try {
    const parsed = JSON.parse(trimmed)
    if (!Array.isArray(parsed)) return [{ label: trimmed }]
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
    return [{ label: trimmed }]
  }
}

function sanitizeFileName(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .toLowerCase() || 'grille'
}

const REPEAT_SYMBOLS = ['||:', ':|:', ':||']

/** Un marqueur peut porter un signe de reprise ET du texte (« ||: Intro »). */
function splitMarker(value: string): { repeat: string; text: string } {
  const v = (value || '').trim()
  for (const symbol of REPEAT_SYMBOLS) {
    if (v.startsWith(symbol)) return { repeat: symbol, text: v.slice(symbol.length).trim() }
    if (v.endsWith(symbol)) return { repeat: symbol, text: v.slice(0, -symbol.length).trim() }
  }
  return { repeat: '', text: v }
}

const isRepeatMarker = (value: string) => splitMarker(value).repeat !== ''

/** Double barre + les deux points, sur le bord de la mesure (x = ce bord). */
function drawRepeatBarline(doc: jsPDF, edgeX: number, y: number, h: number, side: 'left' | 'right') {
  const dir = side === 'left' ? 1 : -1
  doc.setFillColor(30, 27, 75)
  // barre epaisse collee au bord, puis barre fine
  doc.rect(side === 'left' ? edgeX : edgeX - 1.4, y, 1.4, h, 'F')
  const thinX = side === 'left' ? edgeX + 2.2 : edgeX - 2.9
  doc.rect(thinX, y, 0.7, h, 'F')
  // les deux points, de part et d'autre du centre
  const dotX = edgeX + dir * 4.6
  doc.circle(dotX, y + h / 2 - 1.8, 0.6, 'F')
  doc.circle(dotX, y + h / 2 + 1.8, 0.6, 'F')
}

/* Quadrillage : trait fin entre les temps, trait epais entre les mesures. */
const BAR_LINE_W = 0.6
const BEAT_LINE_W = 0.2

function drawRoundedRect(doc: jsPDF, x: number, y: number, w: number, h: number, fill: string, stroke: string) {
  doc.setFillColor(fill)
  doc.setDrawColor(stroke)
  doc.setLineWidth(BAR_LINE_W)
  doc.roundedRect(x, y, w, h, 1.5, 1.5, 'FD')
  doc.setLineWidth(BEAT_LINE_W)
}

function generateChartPdf(chart: any, textSize: number) {
  const bpb = beatsPerBar(chart.timeSignature)
  const bpr = Math.max(1, Number(chart.barsPerRow) || 4)
  const cells = normalizeCells(chart.cells, chart.totalBars, bpb)
  const sounds = parseChartSounds(chart.sons)
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const margin = 12
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const contentW = pageW - margin * 2
  const cellW = contentW / bpr
  const barHeaderH = 6
  const beatH = 16
  const rowH = barHeaderH + beatH
  const rowGap = 4
  const footerBottom = pageH - margin

  const drawHeader = () => {
    doc.setTextColor(17, 24, 39)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    doc.text(chart.title, margin, 18, { maxWidth: contentW * 0.7 })

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(107, 114, 128)
    const meta = [
      chart.song?.title ? `Morceau : ${chart.song.title}` : null,
      chart.tempo ? `Tempo : ${chart.tempo}` : null,
      chart.keySignature ? `Tonalite : ${chart.keySignature}` : null,
      chart.timeSignature,
      `${chart.totalBars} mesures`,
    ].filter(Boolean).join('  |  ')
    doc.text(meta, margin, 25, { maxWidth: contentW })
  }

  const drawFooter = () => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(156, 163, 175)
    doc.text('Genere depuis Sol au piano', margin, pageH - 6)
  }

  drawHeader()
  drawFooter()
  let y = 33

  for (let i = 0; i < cells.length; i += bpr) {
    if (y + rowH > footerBottom - 8) {
      doc.addPage()
      drawHeader()
      drawFooter()
      y = 33
    }

    const rowIndex = Math.floor(i / bpr)
    const pendingLabels: { x: number; y: number; annotL: string; annotR: string; maxL: number }[] = []
    for (let j = 0; j < bpr; j++) {
      const barIdx = i + j
      const bar = cells[barIdx]
      const x = margin + j * cellW
      if (!bar) continue

      // Couleur de section si définie, sinon alternance de lignes
      const barFill = bar.c ?? (rowIndex % 2 === 0 ? '#ffffff' : '#f9fafb')
      drawRoundedRect(doc, x, y, cellW, rowH, barFill, '#9ca3af')
      doc.setDrawColor('#e5e7eb')
      doc.line(x, y + barHeaderH, x + cellW, y + barHeaderH)

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(6.5)
      doc.setTextColor(156, 163, 175)
      doc.text(String(barIdx + 1), x + 1.8, y + 4.2)

      // Les signes de reprise sont dessines sur le bord de la mesure, comme sur
      // une partition : bien plus lisibles qu'un « :|| » ecrit en petit.
      if (isRepeatMarker(bar.l)) drawRepeatBarline(doc, x, y, rowH, 'left')
      if (isRepeatMarker(bar.r)) drawRepeatBarline(doc, x + cellW, y, rowH, 'right')

      // Les libellés de mesure sont dessinés après la ligne entière (voir plus bas) :
      // un libellé long peut ainsi déborder sur la mesure suivante sans être recouvert.
      const annotL = splitMarker(bar.l).text
      const annotR = splitMarker(bar.r).text
      if (annotL || annotR) {
        const nextL = splitMarker(cells[barIdx + 1]?.l || '').text
        const nextFree = j < bpr - 1 && !nextL && !isRepeatMarker(cells[barIdx + 1]?.l || '')
        pendingLabels.push({ x, y, annotL, annotR, maxL: cellW - 10 + (nextFree ? cellW : 0) })
      }

      // Textes de temps : une bande sous la bandelette, une en bas de la mesure
      const above = Array.isArray(bar.n) ? bar.n : []
      const below = Array.isArray(bar.s) ? bar.s : []
      const hasText = (arr: any[]) => arr.some((v) => typeof v === 'string' && v.trim() !== '')
      const notesH = hasText(above) ? 3.6 : 0
      const belowH = hasText(below) ? 3.6 : 0
      const drawStrip = (arr: any[], baselineY: number, rgb: [number, number, number]) => {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(6.5)
        doc.setTextColor(...rgb)
        for (let k = 0; k < bpb; k++) {
          const text = (arr[k] || '').trim()
          if (!text) continue
          doc.text(text, x + (cellW / bpb) * (k + 0.5), baselineY, {
            align: 'center', maxWidth: cellW / bpb - 1.5,
          })
        }
      }
      if (notesH) drawStrip(above, y + barHeaderH + 2.6, [55, 48, 163])
      if (belowH) drawStrip(below, y + rowH - 1.2, [71, 85, 105])

      for (let beatIdx = 0; beatIdx < bpb; beatIdx++) {
        const beatX = x + (cellW / bpb) * beatIdx
        if (beatIdx > 0) {
          doc.setDrawColor('#d1d5db')
          doc.setLineWidth(BEAT_LINE_W)
          doc.line(beatX, y + barHeaderH + notesH, beatX, y + rowH - belowH)
        }
        const beat = bar.b[beatIdx] || ''
        if (!beat.trim()) continue
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(textSize)
        doc.setTextColor(17, 24, 39)
        const parts = beat.trim().split(/\s+/).slice(0, 3)
        const centerX = beatX + cellW / bpb / 2
        const baseY = y + barHeaderH + notesH + 7
        // Un accord ne passe jamais à la ligne : on réduit la police pour qu'il tienne dans le temps.
        const avail = cellW / bpb - 1.2
        parts.forEach((part, index) => {
          doc.setFontSize(textSize)
          const w = doc.getTextWidth(part)
          if (w > avail) doc.setFontSize(Math.max(5, (textSize * avail) / w))
          doc.text(part, centerX, baseY + index * Math.max(4, textSize * 0.38), { align: 'center' })
        })
      }
    }
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(30, 27, 75)
    for (const lab of pendingLabels) {
      const fit = (text: string, maxW: number) => {
        doc.setFontSize(9.5)
        const w = doc.getTextWidth(text)
        if (w > maxW) doc.setFontSize(Math.max(5.5, (9.5 * maxW) / w))
      }
      const rW = lab.annotR ? (() => { doc.setFontSize(9.5); return doc.getTextWidth(lab.annotR) })() : 0
      if (lab.annotL) {
        fit(lab.annotL, lab.maxL - (rW > 0 && lab.maxL <= cellW ? Math.min(rW, cellW * 0.4) : 0))
        doc.text(lab.annotL, lab.x + 8, lab.y + 4.6)
      }
      if (lab.annotR) {
        fit(lab.annotR, cellW * 0.45)
        doc.text(lab.annotR, lab.x + cellW - 3.5, lab.y + 4.6, { align: 'right' })
      }
    }
    y += rowH + rowGap
  }

  if (sounds.length > 0) {
    if (y + 24 > footerBottom) {
      doc.addPage()
      drawHeader()
      drawFooter()
      y = 33
    }
    y += 2
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(55, 65, 81)
    doc.text('SONS :', margin, y)
    y += 5
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    sounds.forEach((sound) => {
      const line = `${sound.bar ? `Mesure ${sound.bar} - ` : ''}${sound.label}${sound.url ? ` - ${sound.url}` : ''}`
      const wrapped = doc.splitTextToSize(line, contentW)
      if (y + wrapped.length * 4 > footerBottom) {
        doc.addPage()
        drawHeader()
        drawFooter()
        y = 33
      }
      doc.text(wrapped, margin, y)
      y += wrapped.length * 4 + 1
    })
  }

  return Buffer.from(doc.output('arraybuffer'))
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Non authentifie.' }, { status: 401 })

  const chartId = Number(params.id)
  const userId = Number(session.user.id)
  const isAdmin = session.user.siteRole === 'ADMIN'
  const body = await req.json().catch(() => ({}))
  const textSize = Math.max(9, Math.min(22, Number(body.textSize) || 12))

  const chart = await prisma.chordChart.findUnique({
    where: { id: chartId },
    include: {
      group: { select: { id: true, createdBy: true, chefPermissions: true } },
      song: { select: { id: true, title: true, groupId: true } },
    },
  })
  if (!chart) return NextResponse.json({ error: 'Grille introuvable.' }, { status: 404 })
  if (!chart.songId || !chart.song) {
    return NextResponse.json({ error: 'Cette grille doit d’abord etre liee a un morceau pour creer une ressource PDF.' }, { status: 400 })
  }

  const membership = await prisma.groupMember.findUnique({
    where: { userId_groupId: { userId, groupId: chart.groupId } },
  })
  if (!isAdmin && !membership) return NextResponse.json({ error: 'Acces refuse.' }, { status: 403 })

  if (!isAdmin && membership?.groupRole !== 'CHEF') {
    return NextResponse.json({ error: 'Seul un chef peut ajouter une ressource au morceau.' }, { status: 403 })
  }
  if (!isAdmin && !coChefCanDo(chart.group, userId, isAdmin, 'ressources', 'create')) {
    return NextResponse.json({ error: 'Action non autorisee par le fondateur du groupe.' }, { status: 403 })
  }

  const pdf = generateChartPdf(chart, textSize)
  const storageInfo = await getGroupStorageInfo(chart.groupId)
  if (storageInfo.limitBytes <= 0) {
    return NextResponse.json({ error: "L'ajout de fichiers n'est pas activé pour ce groupe.", code: 'PLAN_FEATURE_LOCKED' }, { status: 403 })
  }
  if (storageInfo.usedBytes + pdf.length > storageInfo.limitBytes) {
    return NextResponse.json({ error: 'Quota de stockage depasse.', code: 'STORAGE_QUOTA_EXCEEDED' }, { status: 413 })
  }

  const uploadDir = process.env.UPLOAD_DIR || './public/uploads'
  fs.mkdirSync(uploadDir, { recursive: true })
  const fileName = `${Date.now()}-grille-${sanitizeFileName(chart.title)}.pdf`
  const filePath = path.join(uploadDir, fileName)
  fs.writeFileSync(filePath, pdf)
  const relativePath = filePath.startsWith('./public')
    ? filePath.replace('./public', '')
    : `/uploads/${path.basename(filePath)}`

  const resourceName = `Grille - ${chart.title}`
  const [resource] = await prisma.$transaction([
    prisma.resource.create({
      data: {
        songId: chart.songId,
        name: resourceName,
        type: 'PDF',
        filePath: relativePath,
        fileSize: pdf.length,
        uploadedById: userId,
      },
    }),
    prisma.group.update({
      where: { id: chart.groupId },
      data: { storageUsedBytes: { increment: BigInt(pdf.length) } },
    }),
  ])

  return NextResponse.json({ ok: true, resource }, { status: 201 })
}

// Téléchargement direct (aucun enregistrement) : tout membre du groupe, même sans morceau lié.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Non authentifie.' }, { status: 401 })

  const userId = Number(session.user.id)
  const isAdmin = session.user.siteRole === 'ADMIN'
  const textSize = Math.max(9, Math.min(22, Number(new URL(req.url).searchParams.get('textSize')) || 12))

  const chart = await prisma.chordChart.findUnique({
    where: { id: Number(params.id) },
    include: {
      group: { select: { id: true, createdBy: true, chefPermissions: true } },
      song: { select: { id: true, title: true, groupId: true } },
    },
  })
  if (!chart) return NextResponse.json({ error: 'Grille introuvable.' }, { status: 404 })

  const membership = await prisma.groupMember.findUnique({
    where: { userId_groupId: { userId, groupId: chart.groupId } },
  })
  if (!isAdmin && !membership) return NextResponse.json({ error: 'Acces refuse.' }, { status: 403 })

  const pdf = generateChartPdf(chart, textSize)
  const raw = `${chart.title || 'grille'}.pdf`
  const ascii = raw.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, '_').replace(/["\\/]/g, '_')
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(raw)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
