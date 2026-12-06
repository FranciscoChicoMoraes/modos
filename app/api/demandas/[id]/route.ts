import { NextRequest, NextResponse } from 'next/server'
import { supabaseServidor as supabase } from '@/lib/supabaseServidor'

// nesta versão do Next os parâmetros da rota chegam como promessa
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const { error } = await supabase
      .from('empresas')
      .delete()
      .eq('id', id)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('DELETE /api/demandas/[id]:', error)
    return NextResponse.json({ error: 'Falha ao deletar empresa' }, { status: 500 })
  }
}
