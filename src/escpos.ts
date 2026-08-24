// Monta o buffer ESC/POS do cupom de venda. Gerado na mão (sem lib externa) pra não
// depender de binding nativo — texto puro + os poucos comandos necessários
// (inicializar, cortar papel). Largura fixa em 32 colunas (papel 58mm, o
// tipo mais comum em impressora térmica barata) — ajustar quando confirmar
// o modelo real. Acentos são removidos porque a codepage padrão da maioria
// das impressoras baratas não é UTF-8; sem confirmar o modelo, é mais
// seguro perder o acento do que arriscar caractere quebrado.

export interface ItemVendaImpressao {
  nome: string
  tamanho: string | null
  cor: string | null
  quantidade: number
  preco_unitario: number
}

export interface DadosLoja {
  nome: string
  endereco: string | null
  telefone: string | null
}

export interface VendaParaImprimir {
  venda_id: string
  numero: number
  criado_em: string
  vendedor_nome: string
  cliente_nome: string | null
  forma_pagamento: string
  fiado: boolean
  subtotal: number
  desconto_tipo: "percentual" | "valor" | null
  desconto_valor: number
  valor_total: number
  itens: ItemVendaImpressao[]
}

const LARGURA = 32
const ESC = 0x1b
const GS = 0x1d

const rotuloFormaPagamento: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  cartao_debito: "Cartao debito",
  cartao_credito: "Cartao credito",
}

function removerAcentos(texto: string): string {
  const codigoInicio = 0x0300
  const codigoFim = 0x036f
  let resultado = ""
  for (const caractere of texto.normalize("NFD")) {
    const codigo = caractere.codePointAt(0) ?? 0
    if (codigo < codigoInicio || codigo > codigoFim) resultado += caractere
  }
  return resultado
}

function formatarPreco(valor: number): string {
  return `R$ ${valor.toFixed(2).replace(".", ",")}`
}

function centralizar(texto: string): string {
  const t = removerAcentos(texto).slice(0, LARGURA)
  const espacos = Math.max(0, Math.floor((LARGURA - t.length) / 2))
  return " ".repeat(espacos) + t
}

// `recuo` é aplicado depois da quebra (não embutido no texto de entrada) —
// se fosse embutido, o split(" ") usado pra quebrar palavra por palavra
// colapsaria os espaços extras e o recuo desapareceria.
function quebrarLinha(texto: string, recuo = 0, largura = LARGURA): string[] {
  const larguraUtil = largura - recuo
  const prefixo = " ".repeat(recuo)
  const palavras = removerAcentos(texto).split(" ")
  const linhas: string[] = []
  let atual = ""
  for (const palavra of palavras) {
    const tentativa = (atual + " " + palavra).trim()
    if (tentativa.length > larguraUtil) {
      if (atual) linhas.push(prefixo + atual)
      atual = palavra
    } else {
      atual = tentativa
    }
  }
  if (atual) linhas.push(prefixo + atual)
  return linhas.length > 0 ? linhas : [prefixo]
}

// Texto à esquerda, valor alinhado à direita — se não couber na largura, o
// valor desce pra linha seguinte.
function linhaAlinhada(esquerda: string, direita: string): string {
  const esquerdaLimpa = removerAcentos(esquerda)
  const espacoDisponivel = LARGURA - esquerdaLimpa.length - direita.length
  if (espacoDisponivel < 1) {
    return `${esquerdaLimpa}\n${" ".repeat(Math.max(0, LARGURA - direita.length))}${direita}`
  }
  return esquerdaLimpa + " ".repeat(espacoDisponivel) + direita
}

// Linha "quantidade x nome ........ preço" de um item do carrinho.
function linhaItem(quantidade: number, nome: string, preco: string): string {
  return linhaAlinhada(`${quantidade}x ${nome}`, preco)
}

const SEPARADOR = "-".repeat(LARGURA)
const DUPLO = "=".repeat(LARGURA)

export function montarRecibo(loja: DadosLoja, venda: VendaParaImprimir): Buffer {
  const linhas: string[] = []

  linhas.push(centralizar(loja.nome || "Recibo de venda"))
  if (loja.endereco) quebrarLinha(loja.endereco).forEach((l) => linhas.push(centralizar(l.trim())))
  if (loja.telefone) linhas.push(centralizar(loja.telefone))
  linhas.push(DUPLO)
  linhas.push(`Venda #${venda.numero}`)
  linhas.push(new Date(venda.criado_em).toLocaleString("pt-BR"))
  linhas.push(removerAcentos(`Vendedor(a): ${venda.vendedor_nome}`))
  if (venda.cliente_nome) linhas.push(removerAcentos(`Cliente: ${venda.cliente_nome}`))
  linhas.push(SEPARADOR)

  for (const item of venda.itens ?? []) {
    const variante = [item.tamanho, item.cor].filter(Boolean).join(" - ")
    linhaItem(item.quantidade, item.nome, formatarPreco(item.quantidade * item.preco_unitario))
      .split("\n")
      .forEach((l) => linhas.push(l))
    if (variante) quebrarLinha(variante, 2).forEach((l) => linhas.push(l))
  }

  linhas.push(SEPARADOR)
  if (venda.fiado) {
    linhas.push(centralizar("*** FIADO ***"))
    linhas.push(centralizar("Pagamento pendente"))
  } else {
    linhas.push(
      removerAcentos(`Pagamento: ${rotuloFormaPagamento[venda.forma_pagamento] ?? venda.forma_pagamento}`),
    )
  }

  const descontoAplicado = venda.subtotal - venda.valor_total
  if (descontoAplicado > 0) {
    linhas.push(linhaAlinhada("Subtotal", formatarPreco(venda.subtotal)))
    const rotuloDesconto =
      venda.desconto_tipo === "percentual" ? `Desconto (${venda.desconto_valor}%)` : "Desconto"
    linhas.push(linhaAlinhada(rotuloDesconto, `-${formatarPreco(descontoAplicado)}`))
  }

  linhas.push(DUPLO)
  linhas.push(`TOTAL: ${formatarPreco(venda.valor_total)}`)
  linhas.push(DUPLO)
  linhas.push(centralizar("Obrigado pela preferencia!"))
  // Linhas em branco extras antes do corte: o cortador fica alguns
  // milímetros abaixo da cabeça de impressão, então sem esse espaço o corte
  // acontece em cima da última linha de texto antes do papel avançar o
  // suficiente pra ela ficar visível por completo.
  linhas.push("", "", "", "", "", "")

  const texto = linhas.join("\n") + "\n"

  return Buffer.concat([
    Buffer.from([ESC, 0x40]), // inicializa a impressora
    Buffer.from(texto, "ascii"),
    Buffer.from([GS, 0x56, 0x00]), // corte total do papel
  ])
}
