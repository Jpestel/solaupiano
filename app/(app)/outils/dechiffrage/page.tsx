'use client'

import { useEffect, useRef, useState } from 'react'
import {
  type Alteration, type Cle, type Note, DECALAGE_CLE, SIGNES,
  basculer, libelleArmure, ligneDuBas, nomDeNote, signesArmure,
} from '@/lib/dechiffrage'

/* Géométrie, en unités du dessin */
const BASE = 240 // ligne du bas de la portée
const PAS = 7 // entre une ligne et l'interligne voisin
const X0 = 142 // début de la première colonne (après l'armure la plus longue)
const COL = 65
const HAUTEUR = 312
const MIN = -9, MAX = 15 // positions autorisées par rapport à la ligne du bas
const PAR_BLOC = 8

const vide = (n: number): Note[][] => Array.from({ length: n }, () => [])
const y = (rang: number) => BASE - rang * PAS

/** Rangs des lignes supplémentaires nécessaires pour une note hors de la portée. */
function lignesSupplementaires(rang: number): number[] {
  const out: number[] = []
  for (let r = -2; r >= rang; r -= 2) out.push(r)
  for (let r = 10; r <= rang; r += 2) out.push(r)
  return out
}

interface PorteeProps {
  accords: Note[][]
  debut: number
  nombre: number
  cle: Cle
  armure: number
  onPose: (colonne: number, d: number) => void
}

function Portee({ accords, debut, nombre, cle, armure, onPose }: PorteeProps) {
  const ref = useRef<SVGSVGElement>(null)
  const [survol, setSurvol] = useState<{ c: number; rang: number } | null>(null)
  const largeur = X0 + nombre * COL + 8
  const bas = ligneDuBas(cle)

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
      viewBox={`0 0 ${largeur} ${HAUTEUR}`}
      className="block w-full select-none cursor-pointer text-gray-900 touch-manipulation"
      role="img"
      aria-label={`Portée, accords ${debut + 1} à ${debut + nombre}`}
      onPointerMove={(e) => { if (e.pointerType === 'mouse') setSurvol(position(e)) }}
      onPointerLeave={() => setSurvol(null)}
      onClick={(e) => { const p = position(e); if (p) onPose(debut + p.c, p.rang + bas) }}
    >
      {[0, 2, 4, 6, 8].map((r) => trait(6, largeur - 4, y(r), `l${r}`))}
      {cle === 'sol'
        ? <text x={8} y={BASE - 2} fontSize={62} fill="currentColor">𝄞</text>
        : <text x={10} y={BASE - 22} fontSize={44} fill="currentColor">𝄢</text>}
      {signesArmure(armure, cle).map((s, i) => (
        <text key={i} x={54 + i * 11.5} y={y(s.d - bas) + (armure > 0 ? 6 : 4)} fontSize={20} fill="currentColor">{s.signe}</text>
      ))}

      {accords.slice(debut, debut + nombre).map((accord, i) => {
        const gauche = X0 + i * COL, centre = gauche + COL / 2
        const tries = [...accord].sort((a, b) => a.d - b.d)
        const ecart = tries.length > 1 ? Math.min(18, 104 / (tries.length - 1)) : 18
        let precedent: number | null = null, decale = false, alterations = 0
        return (
          <g key={i}>
            <rect x={gauche + 3} y={4} width={COL - 6} height={122} rx={8} className="fill-gray-100" />
            {/* Les noms sont empilés comme les notes : la plus aiguë en haut. */}
            {tries.map((n, j) => (
              <text key={n.d} x={centre} y={116 - j * ecart} textAnchor="middle"
                fontSize={Math.min(16, ecart + 2)} fontWeight={600} className="fill-indigo-700">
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
      {survol && (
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
  const [accords, setAccords] = useState<Note[][]>(() => vide(PAR_BLOC))
  const [parLigne, setParLigne] = useState(PAR_BLOC)
  const zone = useRef<HTMLDivElement>(null)

  // Sur un écran étroit, 4 accords par ligne pour que les noms restent lisibles.
  useEffect(() => {
    const el = zone.current
    if (!el) return
    const mesurer = () => setParLigne(el.clientWidth < 560 ? 4 : PAR_BLOC)
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  function changerCle(nouvelle: Cle) {
    if (nouvelle === cle) return
    // Les notes gardent leur place sur la portée : c'est leur nom qui change.
    const delta = nouvelle === 'fa' ? -DECALAGE_CLE : DECALAGE_CLE
    setAccords((a) => a.map((accord) => accord.map((n) => ({ ...n, d: n.d + delta }))))
    setCle(nouvelle)
  }

  const poser = (colonne: number, d: number) =>
    setAccords((a) => a.map((accord, i) => (i === colonne ? basculer(accord, d, outil) : accord)))

  const lignes = Math.ceil(accords.length / parLigne)
  const choix = (actif: boolean) =>
    `rounded-lg border px-3 py-1.5 text-sm font-medium ${actif ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`

  return (
    <div className="mx-auto max-w-5xl px-3 py-4 sm:px-6">
      <h1 className="text-xl font-bold text-gray-900">Noms des notes</h1>
      <p className="mt-1 text-sm text-gray-500">
        Cliquez sur la portée pour poser une note, recliquez pour la retirer. Une colonne = un accord. Rien n’est enregistré.
      </p>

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
        {Array.from({ length: lignes }, (_, l) => (
          <Portee key={`${parLigne}-${l}`} accords={accords} debut={l * parLigne}
            nombre={Math.min(parLigne, accords.length - l * parLigne)} cle={cle} armure={armure} onPose={poser} />
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => setAccords((a) => [...a, ...vide(PAR_BLOC)])} className={choix(false)}>+ {PAR_BLOC} colonnes</button>
        <button onClick={() => setAccords(vide(PAR_BLOC))} className={choix(false)}>Tout effacer</button>
      </div>
    </div>
  )
}
