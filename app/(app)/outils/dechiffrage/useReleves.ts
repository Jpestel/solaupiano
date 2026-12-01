'use client'

import { useCallback, useEffect, useState } from 'react'
import { lireReleve, type Releve } from '@/lib/dechiffrage'

export interface Entete { id: number; title: string }

const signature = (titre: string, r: Releve) =>
  JSON.stringify([titre.trim(), r.cle, r.armure, r.chiffrage, r.tempo, r.unite, r.swing, r.mesures])
const QUITTER = 'Des modifications ne sont pas enregistrées. Les abandonner ?'

async function appel(url: string, init?: RequestInit) {
  const res = await fetch(url, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'La demande a échoué. Réessayez.')
  return data
}

/**
 * Enregistrement des relevés : liste, ouverture, sauvegarde, suppression, et
 * mise en garde avant de perdre des modifications.
 */
export function useReleves(courant: Releve, charger: (r: Releve) => void, vierge: () => Releve) {
  const [liste, setListe] = useState<Entete[]>([])
  const [id, setId] = useState<number | null>(null)
  const [titre, setTitre] = useState('')
  const [reference, setReference] = useState(() => signature('', vierge()))
  const [occupe, setOccupe] = useState(false)
  const [erreur, setErreur] = useState('')

  const modifie = signature(titre, courant) !== reference

  const rafraichir = useCallback(async () => {
    const data = await appel('/api/dechiffrage')
    setListe(data.releves)
  }, [])
  useEffect(() => { rafraichir().catch(() => setErreur('La liste de vos relevés n’a pas pu être chargée.')) }, [rafraichir])

  // Fermeture ou rechargement de l'onglet, et clic sur un lien du menu.
  useEffect(() => {
    if (!modifie) return
    const avantFermeture = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    const avantLien = (e: MouseEvent) => {
      const lien = (e.target as Element).closest?.('a[href]')
      if (!lien || lien.getAttribute('target') === '_blank' || lien.hasAttribute('download')) return
      if (!window.confirm(QUITTER)) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('beforeunload', avantFermeture)
    document.addEventListener('click', avantLien, true)
    return () => {
      window.removeEventListener('beforeunload', avantFermeture)
      document.removeEventListener('click', avantLien, true)
    }
  }, [modifie])

  async function faire(action: () => Promise<void>) {
    setOccupe(true)
    setErreur('')
    try { await action() } catch (e) { setErreur(e instanceof Error ? e.message : 'La demande a échoué. Réessayez.') }
    setOccupe(false)
  }

  function repartir() {
    const r = vierge()
    charger(r)
    setId(null)
    setTitre('')
    setReference(signature('', r))
  }

  return {
    liste, id, titre, setTitre, modifie, occupe, erreur,

    enregistrer: () => faire(async () => {
      if (!titre.trim()) throw new Error('Donnez un titre pour enregistrer.')
      const envoye = signature(titre, courant)
      const data = await appel(id ? `/api/dechiffrage/${id}` : '/api/dechiffrage', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: titre, content: courant }),
      })
      setId(data.id)
      setReference(envoye)
      await rafraichir()
    }),

    ouvrir: (cible: number) => {
      if (modifie && !window.confirm(QUITTER)) return
      faire(async () => {
        const { releve } = await appel(`/api/dechiffrage/${cible}`)
        const r = lireReleve(releve.content)
        if (!r) throw new Error('Ce relevé est illisible.')
        charger(r)
        setId(releve.id)
        setTitre(releve.title)
        setReference(signature(releve.title, r))
      })
    },

    nouveau: () => {
      if (modifie && !window.confirm(QUITTER)) return
      setErreur('')
      repartir()
    },

    supprimer: () => {
      const nom = liste.find((r) => r.id === id)?.title ?? titre
      if (!id || !window.confirm(`Supprimer définitivement le relevé « ${nom} » ?`)) return
      faire(async () => {
        await appel(`/api/dechiffrage/${id}`, { method: 'DELETE' })
        repartir()
        await rafraichir()
      })
    },
  }
}
