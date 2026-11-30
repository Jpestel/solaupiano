/**
 * Export PDF de l'outil « Noms des notes » : chaque ligne de la feuille
 * d'impression (un dessin SVG) est convertie en image, puis posée sur des pages A4.
 * Tout se passe dans le navigateur.
 */
const MARGE = 12 // mm, comme à l'impression
const LARGEUR = 210 - 2 * MARGE
const BAS_DE_PAGE = 297 - MARGE
const ENTRE_LIGNES = 6
const PIXELS = 2200 // largeur de l'image : environ 300 points par pouce

async function enImage(svg: SVGSVGElement): Promise<{ canvas: HTMLCanvasElement; ratio: number }> {
  const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number)
  const ratio = h / w
  const copie = svg.cloneNode(true) as SVGSVGElement
  // Hors de la page, les feuilles de style ne s'appliquent plus : tout doit être porté par le dessin.
  copie.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copie.setAttribute('width', String(PIXELS))
  copie.setAttribute('height', String(Math.round(PIXELS * ratio)))
  copie.removeAttribute('class')
  copie.setAttribute('style', 'color:#000;font-family:Helvetica,Arial,sans-serif')

  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copie)], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const image = new Image()
    await new Promise<void>((ok, ko) => {
      image.onload = () => ok()
      image.onerror = () => ko(new Error('Dessin illisible par le navigateur'))
      image.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = PIXELS
    canvas.height = Math.round(PIXELS * ratio)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { canvas, ratio }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function exporterPdf(lignes: SVGSVGElement[], nomFichier: string): Promise<void> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  let y = MARGE
  for (const svg of lignes) {
    const { canvas, ratio } = await enImage(svg)
    const hauteur = LARGEUR * ratio
    if (y > MARGE && y + hauteur > BAS_DE_PAGE) { doc.addPage(); y = MARGE }
    doc.addImage(canvas.toDataURL('image/png'), 'PNG', MARGE, y, LARGEUR, hauteur, undefined, 'FAST')
    y += hauteur + ENTRE_LIGNES
  }
  doc.save(nomFichier)
}
