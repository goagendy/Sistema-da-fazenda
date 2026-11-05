const express = require('express');
const { pool } = require('../db');
const { autenticar } = require('../middleware/auth');
const { period } = require('../validation');
const periodo = req => period(req.query);
const arredondar = v => Math.round((v + Number.EPSILON) * 100) / 100;

const router = express.Router();
router.use(autenticar);

// GET /api/dashboard?ano=&mes=
router.get('/dashboard', async (req, res) => {
  try {
    const { ano, mes, de, ate } = periodo(req);
    const uid = req.usuario.id;
    const base = `WHERE usuario_id=$1 AND status='pago' AND data BETWEEN $2 AND $3`;

    const { rows: tot } = await pool.query(
      `SELECT tipo, sum(valor)::float AS total FROM transacoes ${base} GROUP BY tipo`, [uid, de, ate]);
    const receitas = tot.find(r => r.tipo === 'receita')?.total || 0;
    const despesas = tot.find(r => r.tipo === 'despesa')?.total || 0;

    const { rows: pend } = await pool.query(
      `SELECT
         coalesce(sum(CASE WHEN tipo='despesa' THEN valor END),0)::float AS pagar,
         coalesce(sum(CASE WHEN tipo='receita' THEN valor END),0)::float AS receber,
         count(*)::int AS qtd
       FROM transacoes WHERE usuario_id=$1 AND status='pendente' AND data BETWEEN $2 AND $3`, [uid, de, ate]);

    // comparativo do mês anterior
    const dePrev = mes ? new Date(Date.UTC(ano, mes - 2, 1)) : new Date(Date.UTC(ano - 1, 0, 1));
    const atePrev = mes ? new Date(Date.UTC(ano, mes - 1, 0)) : new Date(Date.UTC(ano - 1, 11, 31));
    const fmt = d => d.toISOString().slice(0, 10);
    const { rows: prev } = await pool.query(
      `SELECT tipo, sum(valor)::float AS total FROM transacoes
       WHERE usuario_id=$1 AND status='pago' AND data BETWEEN $2 AND $3 GROUP BY tipo`,
      [uid, fmt(dePrev), fmt(atePrev)]);
    const recPrev = prev.find(r => r.tipo === 'receita')?.total || 0;
    const desPrev = prev.find(r => r.tipo === 'despesa')?.total || 0;

    // evolução dos últimos 12 meses (independente do filtro)
    const inicio12 = new Date(Date.UTC(ano, (mes || 12) - 12, 1));
    const { rows: serie } = await pool.query(
      `SELECT to_char(data, 'YYYY-MM') AS mes, tipo, sum(valor)::float AS total
       FROM transacoes WHERE usuario_id=$1 AND status='pago' AND data BETWEEN $2 AND $3
       GROUP BY 1, 2 ORDER BY 1`, [uid, fmt(inicio12), ate]);

    const { rows: catDesp } = await pool.query(
      `SELECT coalesce(c.nome,'Sem categoria') AS nome, c.cor, sum(t.valor)::float AS total
       FROM transacoes t LEFT JOIN categorias c ON c.id = t.categoria_id
       WHERE t.usuario_id=$1 AND t.tipo='despesa' AND t.status='pago' AND t.data BETWEEN $2 AND $3
       GROUP BY c.nome, c.cor ORDER BY total DESC`, [uid, de, ate]);

    // pendentes próximas (vencimento)
    const { rows: proximas } = await pool.query(
      `SELECT t.*, c.nome AS categoria_nome FROM transacoes t
       LEFT JOIN categorias c ON c.id = t.categoria_id
       WHERE t.usuario_id=$1 AND t.status='pendente' AND t.data BETWEEN $2 AND $3 ORDER BY t.vencimento NULLS LAST, t.data ASC LIMIT 8`, [uid, de, ate]);

    res.json({
      periodo: { ano, mes, de, ate },
      resumo: {
        receitas, despesas, saldo: arredondar(receitas - despesas),
        saldoMesAnterior: arredondar(recPrev - desPrev),
        variacaoReceitas: recPrev ? ((receitas - recPrev) / recPrev) * 100 : null,
        variacaoDespesas: desPrev ? ((despesas - desPrev) / desPrev) * 100 : null,
        aPagar: pend[0].pagar, aReceber: pend[0].receber, pendentesQtd: pend[0].qtd
      },
      serie12: serie,
      despesasPorCategoria: catDesp,
      pendentesProximas: proximas
    });
  } catch (e) {
    if (!e.status) console.error('Falha financeira:', e.code || e.message);
    res.status(e.status || 500).json({ erro: 'Erro no dashboard.' });
  }
});

// GET /api/relatorios?ano=&mes=&tipo=csv
router.get('/relatorios', async (req, res) => {
  try {
    const { ano, mes, de, ate } = periodo(req);
    const uid = req.usuario.id;
    const { rows } = await pool.query(
      `SELECT t.data, t.tipo, c.nome AS categoria, t.descricao, t.valor::float, t.status, t.forma_pagamento
       FROM transacoes t LEFT JOIN categorias c ON c.id = t.categoria_id
       WHERE t.usuario_id=$1 AND t.status='pago' AND t.data BETWEEN $2 AND $3
       ORDER BY t.data, t.tipo DESC`, [uid, de, ate]);

    const resumo = { receitas: 0, despesas: 0 };
    const porCategoria = Object.create(null);
    const porMes = Object.create(null);
    for (const r of rows) {
      resumo[r.tipo === 'receita' ? 'receitas' : 'despesas'] = arredondar(resumo[r.tipo === 'receita' ? 'receitas' : 'despesas'] + r.valor);
      porCategoria[r.categoria || 'Sem categoria'] = porCategoria[r.categoria || 'Sem categoria'] || { receitas: 0, despesas: 0 };
      porCategoria[r.categoria || 'Sem categoria'][r.tipo === 'receita' ? 'receitas' : 'despesas'] = arredondar(porCategoria[r.categoria || 'Sem categoria'][r.tipo === 'receita' ? 'receitas' : 'despesas'] + r.valor);
      const m = String(r.data).slice(0, 7);
      porMes[m] = porMes[m] || { receitas: 0, despesas: 0 };
      porMes[m][r.tipo === 'receita' ? 'receitas' : 'despesas'] = arredondar(porMes[m][r.tipo === 'receita' ? 'receitas' : 'despesas'] + r.valor);
    }

    if (req.query.formato === 'csv') {
      const esc = v => `"${String(/^[=+@\-\t\r]/.test(String(v ?? '')) ? "'" + v : (v ?? '')).replace(/"/g, '""')}"`;
      let csv = '\ufeffData;Tipo;Categoria;Descrição;Valor;Status;Forma de pagamento\n';
      for (const r of rows) csv += [r.data, r.tipo, r.categoria, r.descricao, String(r.valor).replace('.', ','), r.status, r.forma_pagamento].map(esc).join(';') + '\n';
      csv += `\n"RESUMO";;;;"Receitas";${String(resumo.receitas).replace('.', ',')}\n`;
      csv += `"PERÍODO ${de} a ${ate}";;;;"Despesas";${String(resumo.despesas).replace('.', ',')}\n`;
      csv += `;;;;"Saldo";${String(arredondar(resumo.receitas - resumo.despesas)).replace('.', ',')}\n`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="relatorio-${de}_a_${ate}.csv"`);
      return res.send(csv);
    }

    res.json({ periodo: { ano, mes, de, ate }, resumo, porCategoria, porMes, transacoes: rows });
  } catch (e) {
    if (!e.status) console.error('Falha financeira:', e.code || e.message);
    res.status(e.status || 500).json({ erro: 'Erro ao gerar relatório.' });
  }
});

// GET /api/contas?modo=pagar|receber
router.get('/contas', async (req, res) => {
  try {
    const { de, ate } = periodo(req);
    const modo = req.query.modo === 'receber' ? 'receita' : 'despesa';
    const { rows } = await pool.query(
      `SELECT t.*, c.nome AS categoria_nome,
              CASE WHEN t.vencimento < CURRENT_DATE THEN true ELSE false END AS atrasada
       FROM transacoes t LEFT JOIN categorias c ON c.id=t.categoria_id
       WHERE t.usuario_id=$1 AND t.tipo=$2 AND t.status='pendente' AND t.data BETWEEN $3 AND $4
       ORDER BY t.vencimento NULLS LAST, t.data ASC`, [req.usuario.id, modo, de, ate]);
    const total = rows.reduce((s, r) => s + Number(r.valor), 0);
    res.json({ contas: rows, total, atrasadas: rows.filter(r => r.atrasada).length });
  } catch (e) {
    if (!e.status) console.error('Falha financeira:', e.code || e.message);
    res.status(e.status || 500).json({ erro: 'Erro ao listar contas.' });
  }
});

// GET /api/resultados — desempenho e comparações históricas
router.get('/resultados', async (req, res) => {
  try {
    const uid = req.usuario.id;
    const { ano } = periodo(req);
    const { rows } = await pool.query(
      `SELECT to_char(date_trunc('month', data),'YYYY-MM') AS mes, tipo, sum(valor)::float AS total
       FROM transacoes WHERE usuario_id=$1 AND status='pago' AND data BETWEEN $2 AND $3
       GROUP BY 1,2 ORDER BY 1`, [uid, `${ano - 1}-01-01`, `${ano}-12-31`]);
    const meses = {};
    for (const r of rows) {
      meses[r.mes] = meses[r.mes] || { mes: r.mes, receitas: 0, despesas: 0 };
      meses[r.mes][r.tipo === 'receita' ? 'receitas' : 'despesas'] = r.total;
    }
    const serie = Object.values(meses).map(m => ({ ...m, saldo: arredondar(m.receitas - m.despesas), margem: m.receitas ? ((m.receitas - m.despesas) / m.receitas) * 100 : 0 }));
    const anoAtual = ano, anoPassado = anoAtual - 1;
    const somar = a => serie.filter(s => s.mes.startsWith(String(a))).reduce((t, s) => ({ receitas: arredondar(t.receitas + s.receitas), despesas: arredondar(t.despesas + s.despesas) }), { receitas: 0, despesas: 0 });
    res.json({ serie, anual: { [anoPassado]: somar(anoPassado), [anoAtual]: somar(anoAtual) } });
  } catch (e) {
    if (!e.status) console.error('Falha financeira:', e.code || e.message);
    res.status(e.status || 500).json({ erro: 'Erro nos resultados.' });
  }
});

module.exports = router;
