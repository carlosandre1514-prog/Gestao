/// <reference types="vite/client" />
/** Vendas ligadas? Definido na compilação (vite.config.ts): sem servidor configurado, a parte de conta e planos nem entra no app. */
declare const __SALES__: boolean
/** Quem vende (src/empresa.json), à vista como a lei pede. Nulo com as vendas desligadas. */
declare const __COMPANY__: { razao_social: string; cnpj: string; endereco: string; email: string } | null
