import {
  Briefcase, Building2, Car, Coffee, CreditCard, Dog, Dumbbell, GraduationCap, Heart, House, Laptop, Leaf,
  PiggyBank, Plane, Shirt, ShoppingCart, Store, Users, Wallet, Wrench, type LucideIcon,
} from 'lucide-react'

/** Ícones disponíveis para os perfis (guardados pelo nome no campo `emoji` do perfil). */
export const PROFILE_ICONS: Record<string, LucideIcon> = {
  casa: House, carteira: Wallet, trabalho: Briefcase, empresa: Building2, loja: Store, notebook: Laptop,
  familia: Users, cartao: CreditCard, cofre: PiggyBank, mercado: ShoppingCart, carro: Car, viagem: Plane,
  estudos: GraduationCap, saude: Heart, academia: Dumbbell, pet: Dog, roupas: Shirt, cafe: Coffee, obra: Wrench, natureza: Leaf,
}
export const PROFILE_ICON_KEYS = Object.keys(PROFILE_ICONS)
const LABELS: Record<string, string> = {
  casa: 'Casa', carteira: 'Carteira', trabalho: 'Trabalho', empresa: 'Empresa', loja: 'Loja', notebook: 'Notebook',
  familia: 'Família', cartao: 'Cartão', cofre: 'Cofrinho', mercado: 'Mercado', carro: 'Carro', viagem: 'Viagem',
  estudos: 'Estudos', saude: 'Saúde', academia: 'Academia', pet: 'Pet', roupas: 'Roupas', cafe: 'Café', obra: 'Obra', natureza: 'Natureza',
}

// Perfis criados antes desta versão guardavam um emoji; convertemos para o ícone equivalente.
const LEGACY: Record<string, string> = {
  '🏠': 'casa', '💼': 'trabalho', '🏢': 'empresa', '👩‍💻': 'notebook', '💰': 'cofre', '💳': 'cartao', '📊': 'carteira',
  '🎓': 'estudos', '🛒': 'mercado', '🚗': 'carro', '✈️': 'viagem', '❤️': 'saude', '💜': 'saude', '💙': 'saude',
  '🔥': 'academia', '🌱': 'natureza', '🌸': 'natureza', '🐶': 'pet', '🎯': 'cofre', '🎁': 'loja', '🎸': 'carteira',
  '🎬': 'carteira', '💎': 'cofre', '⭐': 'carteira',
}
export const normalizeIcon = (value: string | undefined | null) =>
  value && PROFILE_ICONS[value] ? value : (value && LEGACY[value]) || 'carteira'

export default function ProfileIcon({ name, size = 18 }: { name: string | undefined | null; size?: number }) {
  const Icon = PROFILE_ICONS[normalizeIcon(name)]
  return <Icon size={size} strokeWidth={1.9} aria-hidden="true"/>
}

/** Grade para escolher o ícone do perfil. */
export function IconPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const current = normalizeIcon(value)
  return <div className="icon-grid" role="radiogroup" aria-label="Ícone do perfil">
    {PROFILE_ICON_KEYS.map(key => <button type="button" key={key} role="radio" aria-checked={current === key} aria-label={LABELS[key]} title={LABELS[key]} className={current === key ? 'on' : ''} onClick={() => onChange(key)}><ProfileIcon name={key} size={19}/></button>)}
  </div>
}
