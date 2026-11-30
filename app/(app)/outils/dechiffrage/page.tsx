'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type Alteration, type Case, type Cle, type Mesure, type Note, DECALAGE_CLE, SIGNES,
  basculer, libelleArmure, ligneDuBas, mettreEnLignes, nomDeNote, signesArmure, TITRE_MAX,
} from '@/lib/dechiffrage'
import { useReleves } from './useReleves'
import { exporterPdf } from '@/lib/dechiffrage-pdf'

/* Géométrie, en unités du dessin */
const BASE = 240 // ligne du bas de la portée
const PAS = 7 // entre une ligne et l'interligne voisin
const X0 = 142 // début de la première colonne (après l'armure la plus longue)
const COL = 65
const HAUTEUR = 312
const MIN = -9, MAX = 15 // positions autorisées par rapport à la ligne du bas
const PAR_MESURE = 4 // emplacements d'une nouvelle mesure ; chacune s'allonge à volonté
const PAR_LIGNE = 8 // emplacements par ligne, à l'écran large comme sur papier
const ETROIT = 4 // emplacements par ligne sur un écran étroit

const mesureVide = (): Mesure => Array.from({ length: PAR_MESURE }, () => [])
const depart = (): Mesure[] => [mesureVide(), mesureVide()]
const contientDesNotes = (m: Mesure) => m.some((a) => a.length > 0)
const releveVierge = () => ({ cle: 'sol' as Cle, armure: 0, mesures: depart() })
const y = (rang: number) => BASE - rang * PAS

/** Feuille imprimée : à l'impression, seule elle apparaît (ni menu, ni boutons). */
const STYLE_IMPRESSION = `
@media screen { .feuille-impression { display: none; } }
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
  body > *:not(.feuille-impression) { display: none !important; }
  .feuille-impression svg { break-inside: avoid; page-break-inside: avoid; margin-bottom: 6mm; }
}
`

/** Rangs des lignes supplémentaires nécessaires pour une note hors de la portée. */
function lignesSupplementaires(rang: number): number[] {
  const out: number[] = []
  for (let r = -2; r >= rang; r -= 2) out.push(r)
  for (let r = 10; r <= rang; r += 2) out.push(r)
  return out
}

interface PorteeProps {
  cases: Case[]
  /** Colonnes que la largeur du dessin doit contenir, pour garder la même échelle d'une ligne à l'autre. */
  capacite: number
  cle: Cle
  armure: number
  /** Absent sur la feuille imprimée. */
  onPose?: (mesure: number, rang: number, d: number) => void
}

/** Hauteur réellement occupée par une ligne : sur papier, on supprime le vide au-dessus et en dessous. */
function cadrage(ligne: Note[][], bas: number): { haut: number; hauteur: number } {
  let haut = 150, fond = BASE + 28 // clé et armure
  for (const accord of ligne) {
    if (accord.length === 0) continue
    const ecart = accord.length > 1 ? Math.min(18, 104 / (accord.length - 1)) : 18
    haut = Math.min(haut, 116 - (accord.length - 1) * ecart - 18)
    for (const n of accord) {
      haut = Math.min(haut, y(n.d - bas) - 12)
      fond = Math.max(fond, y(n.d - bas) + 12)
    }
  }
  return { haut, hauteur: fond - haut }
}

function Portee({ cases, capacite, cle, armure, onPose }: PorteeProps) {
  const nombre = cases.length
  const ref = useRef<SVGSVGElement>(null)
  const [survol, setSurvol] = useState<{ c: number; rang: number } | null>(null)
  const largeur = X0 + capacite * COL + 8
  const fin = X0 + nombre * COL + 4 // bout de la portée
  const bas = ligneDuBas(cle)
  const imprime = !onPose
  const cadre = imprime ? cadrage(cases.map((c) => c.accord), bas) : { haut: 0, hauteur: HAUTEUR }

  function position(e: React.PointerEvent | React.MouseEvent) {
    const r = ref.current!.getBoundingClientRect()
    const k = largeur / r.width
    const px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k
    const c = Math.floor((px - X0) / COL), rang = Math.round((BASE - py) / PAS)
    return c >= 0 && c < nombre && py > 130 && rang >= MIN && rang <= MAX ? { c, rang } : null
  }

  const trait = (x1: number, x2: number, yy: number, key: string) => (
    <line key={key} x1={x1} x2={x2} y1={yy} y2={yy} stroke="currentColor" strokeWidth={1} />
  )

  return (
    <svg
      ref={ref}
      viewBox={`0 ${cadre.haut} ${largeur} ${cadre.hauteur}`}
      className={`block w-full select-none text-gray-900 ${imprime ? '' : 'cursor-pointer touch-manipulation'}`}
      role="img"
      aria-label={`Portée, mesures ${cases[0].mesure + 1} à ${cases[nombre - 1].mesure + 1}`}
      onPointerMove={(e) => { if (!imprime && e.pointerType === 'mouse') setSurvol(position(e)) }}
      onPointerLeave={() => setSurvol(null)}
      onClick={(e) => { if (!onPose) return; const p = position(e); if (p) onPose(cases[p.c].mesure, cases[p.c].rang, p.rang + bas) }}
    >
      {[0, 2, 4, 6, 8].map((r) => trait(6, fin, y(r), `l${r}`))}
      {/* Barres de mesure */}
      {cases.map((c, i) => {
        if (!c.finDeMesure) return null
        const x = i === nombre - 1 ? fin : X0 + (i + 1) * COL
        return <line key={i} x1={x} x2={x} y1={y(8)} y2={y(0)} stroke="currentColor" strokeWidth={1.4} />
      })}
      {cle === 'sol'
        ? <text x={8} y={BASE - 2} fontSize={62} fill="currentColor">𝄞</text>
        : <text x={10} y={BASE - 22} fontSize={44} fill="currentColor">𝄢</text>}
      {signesArmure(armure, cle).map((s, i) => (
        <text key={i} x={54 + i * 11.5} y={y(s.d - bas) + (armure > 0 ? 6 : 4)} fontSize={20} fill="currentColor">{s.signe}</text>
      ))}

      {cases.map(({ accord }, i) => {
        const gauche = X0 + i * COL, centre = gauche + COL / 2
        const tries = [...accord].sort((a, b) => a.d - b.d)
        const ecart = tries.length > 1 ? Math.min(18, 104 / (tries.length - 1)) : 18
        let precedent: number | null = null, decale = false, alterations = 0
        return (
          <g key={i}>
            {!imprime && <rect x={gauche + 3} y={4} width={COL - 6} height={122} rx={8} className="fill-gray-100" />}
            {/* Les noms sont empilés comme les notes : la plus aiguë en haut. */}
            {tries.map((n, j) => (
              <text key={n.d} x={centre} y={116 - j * ecart} textAnchor="middle"
                fontSize={Math.min(16, ecart + 2)} fontWeight={600} fill={imprime ? '#000' : undefined} className={imprime ? undefined : 'fill-indigo-700'}>
                {nomDeNote(n, armure)}
              </text>
            ))}
            {tries.map((n) => {
              // Deux notes voisines (seconde) : la seconde est placée à côté.
              decale = precedent !== null && n.d - precedent === 1 && !decale
              precedent = n.d
              const x = centre + (decale ? 12.5 : 0), rang = n.d - bas
              const decalageAlteration = n.a !== null ? 14 + (alterations++ % 2) * 11 : 0
              return (
                <g key={n.d}>
                  {lignesSupplementaires(rang).map((r) => trait(x - 11, x + 11, y(r), `s${r}`))}
                  <ellipse cx={x} cy={y(rang)} rx={7.4} ry={5.8} fill="currentColor" transform={`rotate(-18 ${x} ${y(rang)})`} />
                  {n.a !== null && (
                    <text x={centre - decalageAlteration} y={y(rang) + 5} textAnchor="middle" fontSize={17} fill="currentColor">
                      {SIGNES[String(n.a)]}
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )
      })}

      {/* Au survol : les lignes supplémentaires jusqu'à la note visée, comme sur une partition. */}
      {survol && survol.c < nombre && (
        <g className="stroke-indigo-500 pointer-events-none">
          {lignesSupplementaires(survol.rang).map((r) => (
            <line key={r} x1={X0 + survol.c * COL + COL / 2 - 13} x2={X0 + survol.c * COL + COL / 2 + 13}
              y1={y(r)} y2={y(r)} strokeWidth={1.2} />
          ))}
          <ellipse cx={X0 + survol.c * COL + COL / 2} cy={y(survol.rang)} rx={7.4} ry={5.8} fill="none" strokeWidth={1.5} />
        </g>
      )}
    </svg>
  )
}

const OUTILS: { valeur: Alteration; texte: string }[] = [
  { valeur: null, texte: 'Selon la clé' },
  { valeur: 1, texte: '♯' },
  { valeur: -1, texte: '♭' },
  { valeur: 0, texte: '♮' },
]

export default function DechiffragePage() {
  const [cle, setCle] = useState<Cle>('sol')
  const [armure, setArmure] = useState(0)
  const [outil, setOutil] = useState<Alteration>(null)
  const [mesures, setMesures] = useState<Mesure[]>(depart)
  const [parLigne, setParLigne] = useState(PAR_LIGNE)
  const [monte, setMonte] = useState(false)
  useEffect(() => setMonte(true), [])
  const feuille = useRef<HTMLDivElement>(null)
  const [etatPdf, setExport] = useState<'' | 'encours' | 'erreur'>('')

  async function telechargerPdf() {
    setExport('encours')
    try {
      const jour = new Date().toLocaleDateString('fr-CA') // AAAA-MM-JJ
      const nom = releves.titre.replace(/[\\/:*?"<>|]+/g, ' ').trim() || `noms-des-notes-${jour}`
      await exporterPdf(Array.from(feuille.current!.querySelectorAll('svg')), `${nom}.pdf`)
      setExport('')
    } catch {
      setExport('erreur')
    }
  }
  const zone = useRef<HTMLDivElement>(null)
  const releves = useReleves(
    { cle, armure, mesures },
    (r) => { setCle(r.cle); setArmure(r.armure); setMesures(r.mesures) },
    releveVierge,
  )

  // Sur un écran étroit, 4 emplacements par ligne pour que les noms restent lisibles.
  useEffect(() => {
    const el = zone.current
    if (!el) return
    const mesurer = () => setParLigne(el.clientWidth < 560 ? ETROIT : PAR_LIGNE)
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  function changerCle(nouvelle: Cle) {
    if (nouvelle === cle) return
    // Les notes gardent leur place sur la portée : c'est leur nom qui change.
    const delta = nouvelle === 'fa' ? -DECALAGE_CLE : DECALAGE_CLE
    setMesures((ms) => ms.map((m) => m.map((accord) => accord.map((n) => ({ ...n, d: n.d + delta })))))
    setCle(nouvelle)
  }

  const poser = (mesure: number, rang: number, d: number) =>
    setMesures((ms) => ms.map((m, i) => (i !== mesure ? m : m.map((accord, j) => (j === rang ? basculer(accord, d, outil) : accord)))))

  const aDesNotes = mesures.some(contientDesNotes)

  const ajouterMesure = () => setMesures((ms) => [...ms, mesureVide()])
  const allonger = (mesure: number) => setMesures((ms) => ms.map((m, i) => (i === mesure ? [...m, []] : m)))

  function raccourcir(mesure: number) {
    const dernier = mesures[mesure][mesures[mesure].length - 1]
    if (dernier.length > 0 && !window.confirm('Le dernier emplacement contient des notes. Le retirer ?')) return
    setMesures((ms) => ms.map((m, i) => (i === mesure ? m.slice(0, -1) : m)))
  }

  function retirerMesure() {
    if (contientDesNotes(mesures[mesures.length - 1]) && !window.confirm('La dernière mesure contient des notes. La supprimer ?')) return
    setMesures((ms) => ms.slice(0, -1))
  }

  function toutEffacer() {
    if (aDesNotes && !window.confirm('Effacer toutes les mesures ?')) return
    setMesures(depart())
  }

  /** Les commandes + et − de chaque mesure, placées au-dessus de l'endroit où elle se termine. */
  const commandes = (cases: Case[], capacite: number) => {
    const largeur = X0 + capacite * COL + 8
    const petit = 'flex h-6 w-6 items-center justify-center rounded-md border border-gray-200 bg-white text-base leading-none text-gray-600 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-30'
    return (
      <div className="relative h-7">
        {cases.map((c, i) => c.finDeMesure && (
          <div key={c.mesure} className="absolute top-0 flex items-center gap-1"
            style={{ right: `${((largeur - X0 - (i + 1) * COL + 3) / largeur) * 100}%` }}>
            <button onClick={() => raccourcir(c.mesure)} disabled={mesures[c.mesure].length <= 1} className={petit}
              aria-label={`Retirer une colonne à la mesure ${c.mesure + 1}`} title="Retirer une colonne">−</button>
            <button onClick={() => allonger(c.mesure)} className={petit}
              aria-label={`Ajouter une colonne à la mesure ${c.mesure + 1}`} title="Ajouter une colonne">+</button>
          </div>
        ))}
      </div>
    )
  }

  // Sur papier, les mesures vides de la fin ne sont pas imprimées.
  let dernierePleine = mesures.length - 1
  while (dernierePleine > 0 && !contientDesNotes(mesures[dernierePleine])) dernierePleine--
  const aImprimer = mettreEnLignes(mesures.slice(0, dernierePleine + 1), PAR_LIGNE)

  const choix = (actif: boolean) =>
    `rounded-lg border px-3 py-1.5 text-sm font-medium ${actif ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`

  return (
    <div className="mx-auto max-w-5xl px-3 py-4 sm:px-6">
      <h1 className="text-xl font-bold text-gray-900">Noms des notes</h1>
      <p className="mt-1 text-sm text-gray-500">
        Cliquez sur la portée pour poser une note, recliquez pour la retirer. Une colonne = un accord. Au-dessus de chaque mesure, + et − ajoutent ou retirent des colonnes. Donnez un titre et enregistrez pour retrouver votre travail.
      </p>

      <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3">
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); releves.enregistrer() }}>
          <input value={releves.titre} onChange={(e) => releves.setTitre(e.target.value)} maxLength={TITRE_MAX}
            placeholder="Titre du relevé" aria-label="Titre du relevé"
            className="min-w-0 flex-1 basis-48 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-900" />
          <button type="submit" disabled={releves.occupe}
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
            💾 Enregistrer
          </button>
        </form>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select value={releves.id ?? ''} disabled={releves.occupe || releves.liste.length === 0}
            onChange={(e) => { if (e.target.value) releves.ouvrir(Number(e.target.value)) }} aria-label="Ouvrir un de mes relevés"
            className="min-w-0 max-w-full flex-1 basis-48 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-800 disabled:text-gray-400">
            <option value="" disabled>{releves.liste.length ? `Ouvrir un relevé (${releves.liste.length})…` : 'Aucun relevé enregistré'}</option>
            {releves.liste.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </select>
          <button onClick={releves.nouveau} disabled={releves.occupe} className={choix(false)}>Nouveau</button>
          {releves.id && <button onClick={releves.supprimer} disabled={releves.occupe} className={choix(false)}>Supprimer</button>}
        </div>
        <p role="status" className={`mt-1.5 text-xs ${releves.erreur ? 'text-red-600' : releves.modifie ? 'text-amber-700' : 'text-green-700'}`}>
          {releves.erreur || (releves.modifie ? 'Modifications non enregistrées' : releves.id ? 'Enregistré' : '\u00a0')}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button onClick={() => changerCle('sol')} aria-pressed={cle === 'sol'} className={choix(cle === 'sol')}>Clé de sol</button>
        <button onClick={() => changerCle('fa')} aria-pressed={cle === 'fa'} className={choix(cle === 'fa')}>Clé de fa</button>
        <select value={armure} onChange={(e) => setArmure(Number(e.target.value))} aria-label="Altérations à la clé"
          className="max-w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-800">
          {Array.from({ length: 15 }, (_, i) => i - 7).map((k) => <option key={k} value={k}>{libelleArmure(k)}</option>)}
        </select>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-sm text-gray-500">Note posée :</span>
        {OUTILS.map((o) => (
          <button key={o.texte} onClick={() => setOutil(o.valeur)} aria-pressed={outil === o.valeur} className={choix(outil === o.valeur)}>
            {o.texte}
          </button>
        ))}
      </div>

      <div ref={zone} className="mt-3 rounded-xl border border-gray-200 bg-white p-1 sm:p-3">
        {mettreEnLignes(mesures, parLigne).map((cases, l) => (
          <div key={`${parLigne}-${l}`}>
            {commandes(cases, parLigne)}
            <Portee cases={cases} capacite={parLigne} cle={cle} armure={armure} onPose={poser} />
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button onClick={ajouterMesure} className={choix(false)}>+ Mesure</button>
        {mesures.length > 1 && <button onClick={retirerMesure} className={choix(false)}>− Mesure</button>}
        <span className="text-sm text-gray-500">{mesures.length} mesure{mesures.length > 1 ? 's' : ''}</span>
        <button onClick={toutEffacer} className={choix(false)}>Tout effacer</button>
        <button onClick={telechargerPdf} disabled={etatPdf === 'encours'} className={`ml-auto ${choix(false)} disabled:opacity-50`}>
          {etatPdf === 'encours' ? 'Préparation…' : '📄 Exporter en PDF'}
        </button>
        <button onClick={() => window.print()}
          className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-indigo-500">
          🖨️ Imprimer
        </button>
      </div>

      {etatPdf === 'erreur' && (
        <p className="mt-2 text-sm text-red-600">Le PDF n’a pas pu être créé. Utilisez « Imprimer », puis « Enregistrer au format PDF ».</p>
      )}

      {monte && createPortal(
        <div ref={feuille} className="feuille-impression">
          <style>{STYLE_IMPRESSION}</style>
          {releves.titre.trim() && (
            <svg viewBox={`0 0 ${X0 + PAR_LIGNE * COL + 8} 44`} className="block w-full">
              <text x={(X0 + PAR_LIGNE * COL + 8) / 2} y={30} textAnchor="middle" fill="#000" fontWeight={700}
                fontSize={Math.min(26, 1150 / releves.titre.trim().length)}>{releves.titre.trim()}</text>
            </svg>
          )}
          {aImprimer.map((cases, l) => (
            <Portee key={l} cases={cases} capacite={PAR_LIGNE} cle={cle} armure={armure} />
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}
