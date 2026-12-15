// Credenciais de uma conta ja semeada no banco por Back-End/test/maestro/semear-contas.ts.
// A regra de derivacao e a mesma dos dois lados; mexer aqui obriga a mexer la.
//
// Indices 1..40  -> conta sem caminhao
// Indices 51..70 -> conta com o caminhao RDB1A23 ja cadastrado

function comDigitos(base) {
  var d = base.split('').map(Number);
  var s = 0;
  for (var i = 0; i < 9; i++) s += d[i] * (10 - i);
  var r = (s * 10) % 11;
  var primeiro = (r === 10 || r === 11) ? 0 : r;

  d.push(primeiro);
  s = 0;
  for (var i = 0; i < 10; i++) s += d[i] * (11 - i);
  r = (s * 10) % 11;
  var segundo = (r === 10 || r === 11) ? 0 : r;

  return base + '' + primeiro + '' + segundo;
}

var indice = Number(INDICE);
var base = String(700000000 + indice);

output.cpf = comDigitos(base);
output.telefone = '62' + base;
output.email = 'bancada' + indice + '@maestro.local';
output.nome = 'Bancada ' + indice;
output.senha = 'senha123';
