'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type Alteration, type Case, type Chiffrage, type Cle, type Colonne, type Figure, type Mesure, type UniteTempo,
  CHIFFRAGES, DECALAGE_CLE, FIGURES, TEMPO_MAX, TEMPO_MIN, TITRE_MAX, UNITES_TEMPO,
  basculer, colonneVide, duree, libelleArmure, mettreEnLignes, occupee,
} from '@/lib/dechiffrage'
import { useReleves } from './useReleves'
import { useLecture } from './useLecture'
import { COL, Portee, X0, largeurDessin } from './Portee'
import { exporterPdf } from '@/lib/dechiffrage-pdf'

const PAR_MESURE = 4 // emplacements d'une nouvelle mesure ; chacune s'allonge à volonté
const PAR_LIGNE = 8 // emplacements par ligne, à l'écran large comme sur papier
const ETROIT = 4 // emplacements par ligne sur un écran étroit

const mesureVide = (): Mesure => Array.from({ length: PAR_MESURE }, colonneVide)
const depart = (): Mesure[] => [mesureVide(), mesureVide()]
const mesureRemplie = (m: Mesure) => m.some(occupee)
const releveVierge = () => ({
  cle: 'sol' as Cle, armure: 0, chiffrage: '4/4' as Chiffrage, tempo: 80, unite: 4 as UniteTempo, swing: false, mesures: depart(),
})
const virgule = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',')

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

const OUTILS: { valeur: Alteration; texte: string }[] = [
  { valeur: null, texte: 'Selon la clé' },
  { valeur: 1, texte: '♯' },
  { valeur: -1, texte: '♭' },
  { valeur: 0, texte: '♮' },
]

/** Saisie exacte du tempo : la valeur n'est prise en compte que lorsqu'elle est dans les limites. */
function ChampTempo({ valeur, onChange }: { valeur: number; onChange: (v: number) => void }) {
  const [texte, setTexte] = useState(String(valeur))
  useEffect(() => setTexte(String(valeur)), [valeur])
  return (
    <input type="number" inputMode="numeric" min={TEMPO_MIN} max={TEMPO_MAX} value={texte} aria-label="Tempo, valeur exacte"
      onChange={(e) => {
        setTexte(e.target.value)
        const v = Number(e.target.value)
        if (Number.isInteger(v) && v >= TEMPO_MIN && v <= TEMPO_MAX) onChange(v)
      }}
      onBlur={() => setTexte(String(valeur))}
      className="w-[4.5rem] rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-900" />
  )
}

export default function DechiffragePage() {
  const [cle, setCle] = useState<Cle>('sol')
  const [armure, setArmure] = useState(0)
  const [outil, setOutil] = useState<Alteration>(null)
  const [mesures, setMesures] = useState<Mesure[]>(depart)
  const [chiffrage, setChiffrage] = useState<Chiffrage>('4/4')
  const [tempo, setTempo] = useState(80)
  const [unite, setUnite] = useState<UniteTempo>(4)
  const [swing, setSwing] = useState(false)
  const [metronome, setMetronome] = useState(true)
  // La durée appliquée aux prochaines notes.
  const [figure, setFigure] = useState<Figure>(4)
  const [point, setPoint] = useState(false)
  const [silence, setSilence] = useState(false)
  const [liee, setLiee] = useState(false)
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
    { cle, armure, chiffrage, tempo, unite, swing, mesures },
    (r) => {
      setCle(r.cle); setArmure(r.armure); setMesures(r.mesures)
      setChiffrage(r.chiffrage); setTempo(r.tempo); setUnite(r.unite); setSwing(r.swing)
    },
    releveVierge,
  )

  // Les mesures vides de la fin ne sont ni imprimées ni jouées.
  let dernierePleine = mesures.length - 1
  while (dernierePleine > 0 && !mesureRemplie(mesures[dernierePleine])) dernierePleine--
  const lecture = useLecture(mesures, chiffrage, tempo, unite, swing, metronome)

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
    setMesures((ms) => ms.map((m) => m.map((c) => ({ ...c, notes: c.notes.map((n) => ({ ...n, d: n.d + delta })) }))))
    setCle(nouvelle)
  }

  const modifier = (mesure: number, rang: number, f: (c: Colonne) => Colonne) =>
    setMesures((ms) => ms.map((m, i) => (i !== mesure ? m : m.map((c, j) => (j === rang ? f(c) : c)))))

  /** Une liaison se pose une fois : le réglage se désactive aussitôt. */
  const liaisonPosee = () => setLiee(false)

  /** Clic sur l'encadré d'une colonne : lui applique la durée choisie. */
  function appliquerDuree(mesure: number, rang: number) {
    const c = mesures[mesure][rang]
    if (silence) {
      // Recliquer le même silence le retire.
      if (c.silence && c.v === figure && c.point === point) { modifier(mesure, rang, colonneVide); return }
      if (c.notes.length > 0 && !window.confirm('Remplacer les notes de cette colonne par un silence ?')) return
      modifier(mesure, rang, () => ({ notes: [], v: figure, point, silence: true, liee: false }))
      return
    }
    if (c.notes.length === 0) return
    modifier(mesure, rang, (x) => ({ ...x, v: figure, point, liee }))
    liaisonPosee()
  }

  /** Clic sur la portée : pose ou retire une note. La première d'une colonne lui donne la durée choisie. */
  function poser(mesure: number, rang: number, d: number) {
    if (silence) { appliquerDuree(mesure, rang); return }
    const nouvelle = mesures[mesure][rang].notes.length === 0
    modifier(mesure, rang, (c) => {
      if (nouvelle) return { notes: basculer([], d, outil), v: figure, point, silence: false, liee }
      const notes = basculer(c.notes, d, outil)
      return notes.length ? { ...c, notes } : colonneVide()
    })
    if (nouvelle) liaisonPosee()
  }

  const aDesNotes = mesures.some(mesureRemplie)

  const ajouterMesure = () => setMesures((ms) => [...ms, mesureVide()])
  const allonger = (mesure: number) => setMesures((ms) => ms.map((m, i) => (i === mesure ? [...m, colonneVide()] : m)))

  function raccourcir(mesure: number) {
    if (occupee(mesures[mesure][mesures[mesure].length - 1]) && !window.confirm('La dernière colonne n’est pas vide. La retirer ?')) return
    setMesures((ms) => ms.map((m, i) => (i === mesure ? m.slice(0, -1) : m)))
  }

  function retirerMesure() {
    if (mesureRemplie(mesures[mesures.length - 1]) && !window.confirm('La dernière mesure n’est pas vide. La supprimer ?')) return
    setMesures((ms) => ms.slice(0, -1))
  }

  function toutEffacer() {
    if (aDesNotes && !window.confirm('Effacer toutes les mesures ?')) return
    setMesures(depart())
  }

  /** Le compte des temps d'une mesure : vert s'il est juste. */
  function compte(mesure: number) {
    const total = mesures[mesure].reduce((t, c) => t + duree(c), 0)
    if (total === 0) return null
    const { total: attendu, temps } = CHIFFRAGES[chiffrage]
    return (
      <span className={`whitespace-nowrap text-xs font-medium ${total === attendu ? 'text-green-700' : 'text-amber-700'}`}
        title={`Mesure ${mesure + 1} : temps comptés sur temps attendus`}>
        {total === attendu ? `${attendu / temps} temps ✓` : `${virgule(total / temps)} sur ${attendu / temps} temps`}
      </span>
    )
  }

  /** Au-dessus de l'endroit où chaque mesure se termine : son compte de temps, − et +. */
  const commandes = (cases: Case[], capacite: number) => {
    const largeur = largeurDessin(capacite)
    const petit = 'flex h-6 w-6 items-center justify-center rounded-md border border-gray-200 bg-white text-base leading-none text-gray-600 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-30'
    return (
      <div className="relative h-7">
        {cases.map((c, i) => c.finDeMesure && (
          <div key={c.mesure} className="absolute top-0 flex items-center gap-1"
            style={{ right: `${((largeur - X0 - (i + 1) * COL + 3) / largeur) * 100}%` }}>
            {/* Sur une seule colonne, la place manque pour le compte. */}
            {Math.min(i, c.rang) > 1 && <span className="mr-1">{compte(c.mesure)}</span>}
            <button onClick={() => raccourcir(c.mesure)} disabled={mesures[c.mesure].length <= 1} className={petit}
              aria-label={`Retirer une colonne à la mesure ${c.mesure + 1}`} title="Retirer une colonne">−</button>
            <button onClick={() => allonger(c.mesure)} className={petit}
              aria-label={`Ajouter une colonne à la mesure ${c.mesure + 1}`} title="Ajouter une colonne">+</button>
          </div>
        ))}
      </div>
    )
  }

  const aImprimer = mettreEnLignes(mesures.slice(0, dernierePleine + 1), PAR_LIGNE)

  const choix = (actif: boolean) =>
    `rounded-lg border px-3 py-1.5 text-sm font-medium ${actif ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`

  return (
    <div className="mx-auto max-w-5xl px-3 py-4 sm:px-6">
      <h1 className="text-xl font-bold text-gray-900">Noms des notes</h1>
      <p className="mt-1 text-sm text-gray-500">
        Cliquez sur la portée pour poser une note, recliquez pour la retirer. Une colonne = un accord, avec sa durée. Pour changer la durée d’une colonne, choisissez-la puis cliquez sur son encadré gris. Au-dessus de chaque mesure, + et − ajoutent ou retirent des colonnes.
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

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-sm text-gray-500">Durée :</span>
        {FIGURES.map((f) => (
          <button key={f.v} onClick={() => { setFigure(f.v); if (f.v === 1) setPoint(false) }} aria-pressed={figure === f.v} className={choix(figure === f.v)}>
            {f.nom}
          </button>
        ))}
        <button onClick={() => { if (figure > 1) setPoint(!point) }} aria-pressed={point} className={choix(point)}>Pointée</button>
        <button onClick={() => { setSilence(!silence); setLiee(false) }} aria-pressed={silence} className={choix(silence)}>Silence</button>
        <button onClick={() => { setLiee(!liee); setSilence(false) }} aria-pressed={liee} className={choix(liee)}>Liée à la suivante</button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-gray-200 bg-white p-3">
        <button onClick={() => (lecture.enCours ? lecture.arreter() : lecture.lire(dernierePleine + 1))} disabled={!lecture.enCours && !aDesNotes}
          className="min-w-[7.5rem] rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
          {lecture.enCours ? '■ Arrêter' : '▶ Écouter'}
        </button>
        <label className="flex items-center gap-1.5 text-sm text-gray-600">
          Mesure
          <select value={chiffrage} onChange={(e) => setChiffrage(e.target.value as Chiffrage)}
            className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-800">
            {Object.keys(CHIFFRAGES).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-gray-600">
          Tempo
          <input type="range" min={TEMPO_MIN} max={TEMPO_MAX} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} className="w-32" />
        </label>
        <span className="flex items-center gap-1.5">
          <ChampTempo valeur={tempo} onChange={setTempo} />
          <select value={unite} onChange={(e) => setUnite(Number(e.target.value) as UniteTempo)} aria-label="Figure comptée par le tempo"
            className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-800">
            {UNITES_TEMPO.map((u) => <option key={u.v} value={u.v}>{u.nom}</option>)}
          </select>
        </span>
        <label className="flex items-center gap-1.5 text-sm text-gray-600">
          <input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} /> Métronome
        </label>
        <label className="flex items-center gap-1.5 text-sm text-gray-600">
          <input type="checkbox" checked={swing} onChange={(e) => setSwing(e.target.checked)} /> Swing ternaire
        </label>
        {lecture.erreur && <p role="alert" className="w-full text-sm text-red-600">{lecture.erreur}</p>}
      </div>

      <div ref={zone} className="mt-3 rounded-xl border border-gray-200 bg-white p-1 sm:p-3">
        {mettreEnLignes(mesures, parLigne).map((cases, l) => (
          <div key={`${parLigne}-${l}`}>
            {commandes(cases, parLigne)}
            <Portee cases={cases} mesures={mesures} capacite={parLigne} cle={cle} armure={armure} chiffrage={chiffrage}
              premiere={l === 0} position={lecture.position} onPose={poser} onDuree={appliquerDuree} />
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
            <svg viewBox={`0 0 ${largeurDessin(PAR_LIGNE)} 44`} className="block w-full">
              <text x={(largeurDessin(PAR_LIGNE)) / 2} y={30} textAnchor="middle" fill="#000" fontWeight={700}
                fontSize={Math.min(26, 1150 / releves.titre.trim().length)}>{releves.titre.trim()}</text>
            </svg>
          )}
          {aImprimer.map((cases, l) => (
            <Portee key={l} cases={cases} mesures={mesures} capacite={PAR_LIGNE} cle={cle} armure={armure}
              chiffrage={chiffrage} premiere={l === 0} />
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}
