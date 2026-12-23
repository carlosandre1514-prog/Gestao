import { validCnpj } from '../src/lib/cnpj.ts'

/** Quem vende. O Decreto 7.962/2013 manda mostrar estes dados em lugar de destaque. Ficam em src/empresa.json. */
export interface Company { razao_social: string; cnpj: string; endereco: string; email: string }

/** O que falta ou está errado, em português. Lista vazia = pode vender. */
export function companyProblems(c: Company) {
  return [
    !c.razao_social.trim() && 'razao_social (nome registrado da empresa)',
    !c.cnpj.trim() ? 'cnpj' : !validCnpj(c.cnpj) && `cnpj (os dígitos de ${c.cnpj} não conferem)`,
    !c.endereco.trim() && 'endereco (rua, número, cidade, UF e CEP)',
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim()) && 'email (o de atendimento)',
  ].filter((x): x is string => !!x)
}
