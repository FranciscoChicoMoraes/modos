// Converte formatos que o navegador não decodifica (HEIC/HEIF do iPhone e
// DNG das câmeras) para JPEG, para que possam ser exibidos e exportados.

export const EXTENSOES_EXTRAS = ['.heic', '.heif', '.dng']

const temExtensao = (nome: string, exts: string[]) =>
  exts.some(ext => nome.toLowerCase().endsWith(ext))

export const ehHeic = (file: File) =>
  /image\/hei[cf]/i.test(file.type) || temExtensao(file.name, ['.heic', '.heif'])

export const ehDng = (file: File) =>
  /image\/x-adobe-dng/i.test(file.type) || temExtensao(file.name, ['.dng'])

// arquivos que valem tentar abrir: imagens comuns + os formatos convertidos
export const ehImagemAceita = (file: File) =>
  file.type.startsWith('image/') || temExtensao(file.name, EXTENSOES_EXTRAS)

const trocarExtensao = (nome: string) => nome.replace(/\.[^.]+$/, '') + '.jpg'

const paraArquivoJpeg = (blob: Blob, nomeOriginal: string) =>
  new File([blob], trocarExtensao(nomeOriginal), { type: 'image/jpeg' })

// ---- DNG: extrai a maior prévia JPEG embutida no arquivo ----

// tamanho em bytes de cada tipo de campo TIFF
const TAMANHO_TIPO: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8
}

const TAG_COMPRESSAO = 0x0103
const TAG_STRIP_OFFSETS = 0x0111
const TAG_STRIP_BYTES = 0x0117
const TAG_JPEG_OFFSET = 0x0201
const TAG_JPEG_TAMANHO = 0x0202
const TAG_SUB_IFDS = 0x014a

type Entrada = { tipo: number; quantidade: number; posicaoValor: number }

const lerValores = (view: DataView, little: boolean, entrada: Entrada): number[] => {
  const tamanho = TAMANHO_TIPO[entrada.tipo] ?? 0
  if (tamanho === 0) return []
  const total = tamanho * entrada.quantidade
  // até 4 bytes o valor fica embutido na própria entrada
  const base = total <= 4 ? entrada.posicaoValor : view.getUint32(entrada.posicaoValor, little)
  const valores: number[] = []
  for (let i = 0; i < entrada.quantidade; i++) {
    const p = base + i * tamanho
    if (p + tamanho > view.byteLength) break
    if (entrada.tipo === 3) valores.push(view.getUint16(p, little))
    else if (entrada.tipo === 4 || entrada.tipo === 9) valores.push(view.getUint32(p, little))
    else if (entrada.tipo === 1 || entrada.tipo === 7) valores.push(view.getUint8(p))
    else valores.push(0)
  }
  return valores
}

const lerIfd = (view: DataView, little: boolean, offset: number) => {
  const entradas = new Map<number, Entrada>()
  if (offset <= 0 || offset + 2 > view.byteLength) return { entradas, proximo: 0 }
  const quantas = view.getUint16(offset, little)
  let p = offset + 2
  for (let i = 0; i < quantas; i++, p += 12) {
    if (p + 12 > view.byteLength) break
    entradas.set(view.getUint16(p, little), {
      tipo: view.getUint16(p + 2, little),
      quantidade: view.getUint32(p + 4, little),
      posicaoValor: p + 8
    })
  }
  const proximo = p + 4 <= view.byteLength ? view.getUint32(p, little) : 0
  return { entradas, proximo }
}

// percorre IFD0, seus SubIFDs e os IFDs seguintes juntando as prévias JPEG
const localizarPrevias = (view: DataView, little: boolean, primeiroIfd: number) => {
  const previas: { offset: number; tamanho: number }[] = []
  const visitados = new Set<number>()
  const fila = [primeiroIfd]

  while (fila.length > 0 && visitados.size < 32) {
    const offset = fila.shift()!
    if (offset <= 0 || visitados.has(offset)) continue
    visitados.add(offset)

    const { entradas, proximo } = lerIfd(view, little, offset)
    const um = (tag: number) => {
      const e = entradas.get(tag)
      return e ? lerValores(view, little, e)[0] : undefined
    }

    const jpegOffset = um(TAG_JPEG_OFFSET)
    const jpegTamanho = um(TAG_JPEG_TAMANHO)
    if (jpegOffset && jpegTamanho) previas.push({ offset: jpegOffset, tamanho: jpegTamanho })

    // imagem inteira comprimida em JPEG (compressão 7): normalmente uma única faixa
    if (um(TAG_COMPRESSAO) === 7) {
      const inicio = um(TAG_STRIP_OFFSETS)
      const bytes = um(TAG_STRIP_BYTES)
      if (inicio && bytes) previas.push({ offset: inicio, tamanho: bytes })
    }

    const subIfds = entradas.get(TAG_SUB_IFDS)
    if (subIfds) fila.push(...lerValores(view, little, subIfds))
    if (proximo) fila.push(proximo)
  }
  return previas
}

// último recurso: procura o maior bloco JPEG (FFD8...FFD9) dentro do arquivo
const varrerJpeg = (bytes: Uint8Array) => {
  let melhor: { offset: number; tamanho: number } | null = null
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] !== 0xff || bytes[i + 1] !== 0xd8 || bytes[i + 2] !== 0xff) continue
    for (let j = i + 2; j + 1 < bytes.length; j++) {
      if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
        const tamanho = j + 2 - i
        if (!melhor || tamanho > melhor.tamanho) melhor = { offset: i, tamanho }
        i = j + 1
        break
      }
    }
  }
  return melhor
}

const extrairPreviaDng = async (file: File): Promise<Blob> => {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)

  let previas: { offset: number; tamanho: number }[] = []
  if (buffer.byteLength >= 8) {
    const marca = view.getUint16(0, true)
    const little = marca === 0x4949
    const bigEndian = marca === 0x4d4d
    if ((little || bigEndian) && view.getUint16(2, little) === 42) {
      previas = localizarPrevias(view, little, view.getUint32(4, little))
    }
  }

  // fica só com blocos que realmente começam com o marcador JPEG
  const validas = previas.filter(p =>
    p.offset > 0 &&
    p.offset + p.tamanho <= bytes.length &&
    bytes[p.offset] === 0xff &&
    bytes[p.offset + 1] === 0xd8
  )
  const escolhida = validas.sort((a, b) => b.tamanho - a.tamanho)[0] ?? varrerJpeg(bytes)
  if (!escolhida) throw new Error(`Sem prévia JPEG em ${file.name}`)

  return new Blob([bytes.slice(escolhida.offset, escolhida.offset + escolhida.tamanho)], {
    type: 'image/jpeg'
  })
}

// ---- entrada única usada pelo app ----

// o conversor de HEIC rejeita com um objeto próprio, não com Error: sem isto
// a tela mostrava sempre "formato não reconhecido" e escondia a causa
const motivoDoErro = (erro: unknown): string => {
  if (erro instanceof Error) return erro.message
  if (erro && typeof erro === 'object') {
    const bruto = erro as { message?: unknown; code?: unknown }
    const mensagem = typeof bruto.message === 'string' ? bruto.message : ''
    const codigo = bruto.code !== undefined ? `código ${String(bruto.code)}` : ''
    const junto = [mensagem, codigo].filter(Boolean).join(', ')
    if (junto) return junto
  }
  return typeof erro === 'string' && erro ? erro : 'motivo desconhecido'
}

// leitor principal de HEIC: usa a libheif atual, que lê os arquivos de 10 bits
// gravados pelo iPhone (os que o leitor antigo recusava)
const heicPorHeicTo = async (file: File): Promise<Blob> => {
  const { heicTo } = await import('heic-to/next')
  return heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 })
}

// reserva: libheif antiga, ainda útil em arquivos que a nova recusa
const heicPorHeic2any = async (file: File): Promise<Blob> => {
  const heic2any = (await import('heic2any')).default
  const convertido = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 })
  return (Array.isArray(convertido) ? convertido[0] : convertido) as Blob
}

const converterHeic = async (file: File): Promise<Blob> => {
  try {
    return await heicPorHeicTo(file)
  } catch (erroNovo) {
    try {
      return await heicPorHeic2any(file)
    } catch (erroAntigo) {
      throw new Error(`${motivoDoErro(erroNovo)}; reserva: ${motivoDoErro(erroAntigo)}`)
    }
  }
}

export const converterSePreciso = async (file: File): Promise<File> => {
  if (ehHeic(file)) {
    return paraArquivoJpeg(await converterHeic(file), file.name)
  }
  if (ehDng(file)) {
    return paraArquivoJpeg(await extrairPreviaDng(file), file.name)
  }
  return file
}

// ---- otimização para trabalhar no Lightroom ----

// Mantém o tamanho da foto e troca a compressão por uma mais leve, em JPEG.
// A ideia é reduzir o peso sem perda visível em pele e produto.
export interface OpcoesDeOtimizacao {
  // maior lado em pixels; 0 mantém a resolução original
  ladoMaior: number
  // 0 a 1; acima de 0.9 a diferença passa a ser imperceptível
  qualidade: number
}

export interface FotoOtimizada {
  arquivo: File
  antes: number
  depois: number
}

// o Lightroom lê a data, a câmera e a lente do bloco EXIF, que o canvas
// descarta: este trecho copia o bloco do original para o arquivo novo
const copiarExif = async (original: Blob, novo: Blob): Promise<Blob> => {
  const bytesOriginais = new Uint8Array(await original.arrayBuffer())
  if (bytesOriginais[0] !== 0xff || bytesOriginais[1] !== 0xd8) return novo

  // procura o segmento APP1 (EXIF) logo no começo do arquivo
  let p = 2
  let exif: Uint8Array | null = null
  while (p + 4 <= bytesOriginais.length && bytesOriginais[p] === 0xff) {
    const marcador = bytesOriginais[p + 1]
    const tamanho = (bytesOriginais[p + 2] << 8) | bytesOriginais[p + 3]
    if (marcador === 0xe1) {
      exif = bytesOriginais.slice(p, p + 2 + tamanho)
      break
    }
    // SOS: daqui para frente são dados da imagem
    if (marcador === 0xda) break
    p += 2 + tamanho
  }
  if (!exif) return novo

  const bytesNovos = new Uint8Array(await novo.arrayBuffer())
  if (bytesNovos[0] !== 0xff || bytesNovos[1] !== 0xd8) return novo

  // reinsere o bloco logo após o início do arquivo novo
  const saida = new Uint8Array(bytesNovos.length + exif.length)
  saida.set(bytesNovos.slice(0, 2), 0)
  saida.set(exif, 2)
  saida.set(bytesNovos.slice(2), 2 + exif.length)
  return new Blob([saida], { type: 'image/jpeg' })
}

// abre a foto da forma mais barata possível: primeiro pelo próprio navegador,
// que lê HEIC no Safari e no macOS, e só então pela conversão por software
const abrirParaDesenho = async (file: File): Promise<{ bitmap: ImageBitmap; origem: Blob }> => {
  const precisaConverter = ehHeic(file) || ehDng(file)
  if (!precisaConverter) {
    try {
      return {
        bitmap: await createImageBitmap(file, { imageOrientation: 'from-image' }),
        origem: file
      }
    } catch {
      // segue para a conversão por software
    }
  }

  let convertido: File
  try {
    convertido = await converterSePreciso(file)
  } catch (erro) {
    throw new Error(`não foi possível converter (${motivoDoErro(erro)})`)
  }

  try {
    return {
      bitmap: await createImageBitmap(convertido, { imageOrientation: 'from-image' }),
      origem: convertido
    }
  } catch {
    // alguns navegadores não aceitam a opção de orientação em arquivo convertido
    return {
      bitmap: await createImageBitmap(convertido),
      origem: convertido
    }
  }
}

export const otimizarParaJpeg = async (
  file: File,
  { ladoMaior, qualidade }: OpcoesDeOtimizacao
): Promise<FotoOtimizada> => {
  const { bitmap, origem } = await abrirParaDesenho(file)
  const maior = Math.max(bitmap.width, bitmap.height)
  const escala = ladoMaior > 0 && maior > ladoMaior ? ladoMaior / maior : 1
  const largura = Math.round(bitmap.width * escala)
  const altura = Math.round(bitmap.height * escala)

  const canvas = document.createElement('canvas')
  canvas.width = largura
  canvas.height = altura
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 2d indisponível')
  // JPEG não guarda transparência: sem este fundo, um PNG transparente
  // sairia com as áreas vazias em preto
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, largura, altura)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, largura, altura)
  bitmap.close()

  const blob = await new Promise<Blob | null>(resolve =>
    canvas.toBlob(resolve, 'image/jpeg', qualidade)
  )
  if (!blob) throw new Error('não foi possível gerar o JPEG')

  const comExif = await copiarExif(origem, blob)
  return {
    arquivo: paraArquivoJpeg(comExif, file.name),
    antes: file.size,
    depois: comExif.size
  }
}
