// Export d'une partition (PDF ou photo) AVEC les repères et notes posés dessus,
// 100 % côté navigateur : chaque page est dessinée sur un canvas puis assemblée en A4.

export interface Annotation { page: number; xPct: number; yPct: number; label: string; kind?: 'BOOKMARK' | 'NOTE'; numero?: number }

function dessiner(ctx: CanvasRenderingContext2D, w: number, h: number, notes: Annotation[]) {
  const u = w / 900 // unité proportionnelle à la largeur de page
  for (const a of notes) {
    const x = a.xPct * w, y = a.yPct * h
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    if (a.kind === 'NOTE') {
      ctx.font = `bold ${13 * u}px sans-serif`
      const t = a.label.slice(0, 40)
      const l = ctx.measureText(t).width + 16 * u, hh = 24 * u
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000000'; ctx.lineWidth = 2 * u
      ctx.beginPath(); ctx.roundRect(x - l / 2, y - hh / 2, l, hh, 6 * u); ctx.fill(); ctx.stroke()
      ctx.fillStyle = '#000000'; ctx.fillText(t, x, y)
    } else {
      const r = 15 * u
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000000'; ctx.lineWidth = 3 * u
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      ctx.fillStyle = '#000000'; ctx.font = `bold ${15 * u}px sans-serif`
      ctx.fillText(String(a.numero ?? ''), x, y)
    }
  }
}

export async function exporterAnnote(url: string, nomFichier: string, notes: Annotation[], estImage: boolean) {
  const { jsPDF } = await import('jspdf')
  let pdf: InstanceType<typeof jsPDF> | null = null
  const ajouter = (canvas: HTMLCanvasElement) => {
    const paysage = canvas.width > canvas.height
    if (!pdf) pdf = new jsPDF({ orientation: paysage ? 'l' : 'p', unit: 'mm', format: 'a4', compress: true })
    else pdf.addPage('a4', paysage ? 'l' : 'p')
    const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight()
    const r = Math.min(W / canvas.width, H / canvas.height)
    const w = canvas.width * r, h = canvas.height * r
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', (W - w) / 2, (H - h) / 2, w, h)
  }
  if (estImage) {
    const blob = await (await fetch(url)).blob()
    const bmp = await createImageBitmap(blob)
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
    const ctx = c.getContext('2d')!; ctx.drawImage(bmp, 0, 0)
    dessiner(ctx, c.width, c.height, notes.filter((n) => n.page === 1))
    ajouter(c)
  } else {
    const { pdfjs } = await import('react-pdf')
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
    const doc = await pdfjs.getDocument(url).promise
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const base = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: 1800 / Math.max(base.width, base.height) })
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
      await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise
      dessiner(ctx, c.width, c.height, notes.filter((n) => n.page === p))
      ajouter(c)
    }
  }
  if (pdf) (pdf as InstanceType<typeof jsPDF>).save(`${nomFichier.replace(/[\\/:*?"<>|]/g, '_') || 'partition'}.pdf`)
}
