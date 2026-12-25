'use strict';
// What the caller says. Every call ends with the plain "Letter X, number Y", so the joke
// never hides the ball. JOKES has exactly one line per ball (1-75); CHEERS fit any ball.
// Changing a line only regenerates the clips that use it.
const JOKES = {
  pt: `Começou a festa! É o primeiro da fila!
Um casalzinho debaixo do visco!
Os três Reis Magos chegaram!
As quatro velas da coroa do Advento!
Toca aqui! Mão cheia!
Meia dúzia de rabanadas, e já sumiram!
O número da sorte! Ou conta de mentiroso!
Biscoitão! Parece um boneco de neve!
As nove renas, contando com o Rodolfo!
Camisa dez! É do rei Pelé!
Duas velinhas acesas, lado a lado!
Uma dúzia de ovos pra fazer a rabanada!
Deu azar? Que nada, aqui dá sorte!
Dia dos namorados é em fevereiro, hein, gringada!
Festa de debutante! Chama pra valsa!
Já pode votar! Mas hoje só vota no panetone!
Cuidado com o peru, que ele tá de olho!
Maior de idade! Já pode lavar a louça da ceia!
Quase vinte! Bateu na trave!
Vinte de dezembro, e o presente ainda não foi comprado!
Chegou o verão no Brasil, e aqui só neve!
Dois patinhos na lagoa! Quá, quá!
Antevéspera! Corre que o shopping vai fechar!
É véspera de Natal! Hoje o Papai Noel não dorme!
É Natal! É Natal! Feliz Natal, minha gente!
O dia seguinte! Só sobrou farofa!
Quase no fim do ano, e a dieta fica pra janeiro!
Fevereiro inteirinho, e ainda tem panetone!
Ano bissexto! Esse aparece de vez em quando!
Trinta dias pra pagar o presente do amigo secreto!
Feliz ano novo! Pula sete ondinhas!
Tá frio? Trinta e dois é no Rio de Janeiro!
A idade de Cristo! O aniversariante da festa!
Quem comeu a última rabanada? Confessa!
Metade de setenta! Faz a conta aí, vovó!
Três dúzias de brigadeiro! E ninguém dividiu!
Tá com febre? É febre de bingo!
Trinta e oito graus à sombra, e o Papai Noel de casaco!
Quase quarentão, e ainda acredita em Papai Noel!
Ali Babá e os quarenta ladrões de sobremesa!
Quarenta e um, e o tio já dormiu no sofá!
Corre mais que maratona! Quarenta e dois quilômetros até a geladeira!
Cadê a tia do pavê? É pra ver ou pra comer?
Dois quatros de mãos dadas! Que fofura!
Fim do primeiro tempo! Bora pro intervalo!
Quarenta e seis bolinhas na árvore, e o gato derrubou todas!
Olha o trenó passando! Segura o chapéu!
Quatro dúzias de uvas-passas, e todas no arroz!
Quase cinquenta! Mas com corpinho de trinta!
Meio século! Respeita os cabelos brancos!
Uma boa ideia! Mas só depois da ceia!
Um baralho inteirinho! Mas hoje é noite de bingo!
Não faz bagunça, que o Papai Noel tá vendo!
Quem embrulhou esse presente? Tem mais fita que papel!
Dois cincos gêmeos! Ganharam a mesma meia!
Aperta o cinto, que ainda tem sobremesa!
Alô, chaminé? O Papai Noel ficou entalado!
Brasil campeão na Suécia! O primeiro caneco!
Quase sessenta, e dançando até o chão!
Vovó chegou! Todo mundo pedindo bênção!
Sessenta e um, e o vovô rouba no bingo!
Brasil bicampeão no Chile! Solta o grito!
Jingle bells, jingle bells! Acabou o papel!
O peru tá no forno, e o povo tá com fome!
Fila preferencial! Pode passar na frente!
Dois patinhos? Não! Dois seis de pernas pro ar!
Quem tem sessenta e sete ganha abraço dobrado!
Sessenta e oito luzinhas, e só uma queimada! Adivinha qual?
De cabeça pra baixo dá no mesmo!
Brasil tricampeão no México! Que timaço!
Já passou dos setenta, e ainda sobe em árvore de Natal!
Seis dúzias de cartões, e nenhum foi pro correio!
Chegou a hora do amigo da onça! Esconde o presente bom!
Penúltima bolinha! Segura o coração!
A última da cartela! Acabou o saco do Papai Noel!`.split('\n'),
  en: `Kick off the party! First in line!
Two turtle doves, cooing away!
Three French hens! Or three wise men, take your pick!
Four calling birds, and none of them called ahead!
Five golden rings! Sing it with me!
Half a dozen cookies, and Santa ate them all!
Lucky seven! Rub it for good luck!
Looks like a snowman, doesn't it?
Nine reindeer, counting Rudolph!
Ten lords a leaping! Mind the furniture!
Two candy canes, side by side!
A dozen eggs, and all of them in the eggnog!
Unlucky for some, but not tonight!
Fourteen presents, and not one with batteries!
Halfway down the chimney, and stuck!
Sweet sixteen, and never been under the mistletoe!
Dancing queen! Young and sweet!
Eighteen wheels, and a sleigh on top!
Nearly twenty! So close!
Twenty candles, and one fire extinguisher!
Key to the door! And the snow is behind it!
Two little ducks! Quack, quack!
Two more sleeps! Hide the presents!
It's Christmas Eve! Santa is on his way!
Merry Christmas, everybody!
Boxing Day! Who wants leftovers?
Twenty seven pairs of socks! Thanks, Grandma!
February called, and it wants its days back!
A leap day! You don't see that one often!
Thirty flirty mince pies!
Happy New Year! Oh wait, too early!
Freezing point! Put a hat on!
Thirty three lights are out, and we can't find which!
Ask for more! There's always more gravy!
Jump and jive! Uncle Bob is on the dance floor!
Three dozen carols, and only one we know!
Fever? That's bingo fever!
Thirty eight unread cards from people we forgot!
Thirty nine steps, straight to the fridge!
Life begins! Pass the pudding!
Forty one ways to say, I kept the receipt!
The answer to life, the universe, and everything!
Down on your knees! There's a cookie under the couch!
Two fours holding hands! Adorable!
Halfway there! Hold on to your cards!
Forty six ornaments, and the cat got every one!
Look out! Low flying sleigh!
Four dozen gingerbread men, and they're all running!
Forty niners! There's gold in that stocking!
Half a century! And still on the nice list!
Fifty one pounds of turkey! Bring a bigger oven!
A full deck of cards! But tonight, it's bingo!
Who shook the presents? Santa saw that!
More tape than paper! Who wrapped this?
Snakes alive! Oh, it's only tinsel!
Loosen your belt! Dessert is coming!
Fifty seven varieties of fruitcake! Send help!
Make them wait! It's worth it!
Fifty nine seconds until somebody yells bingo!
Grandma's here! Hugs for everyone!
Baker's bun! Fresh from the oven!
Sixty two, and still peeking under the tree!
Jingle bells! Who ate the bells?
When I'm sixty four! Come on, sing it!
Old age pension! Drinks are on you!
Clickety click! Hear those reindeer hooves!
Sixty seven snowballs, and one very brave uncle!
Saving grace! Grace, did you save some pie?
Same thing upside down! Go on, check!
Three score and ten, and climbing the tree again!
Bang on the drum! Sorry, neighbours!
Six dozen roses! Somebody is in trouble!
Queen bee! Everybody bow!
One more to go! Hold your breath!
Top of the shop! Santa's sack is empty!`.split('\n'),
};
const CHEERS = {
  pt: `Ho, ho, ho! Olha a pedra aí!
Atenção, cambada! Lá vem ela!
Tira a mão da rabanada e olha a cartela!
Segura essa, que veio quentinha do forno!
Rufem os tambores!
O Papai Noel mandou essa por encomenda!
Acorda, vovô! Essa pode ser a sua!
Quem tem, marca! Quem não tem, chora!
Saiu do saco do Papai Noel!
Essa veio de trenó, direto do Polo Norte!
Silêncio na plateia!
Tá todo mundo de olho? Então marca!
Essa desceu pela chaminé!
Larga o celular! Não, pera, a cartela tá nele!
Quem gritar bingo errado lava a louça!
As renas escolheram essa!
Olha a bolinha! Olha a bolinha!
Essa é pra quem se comportou o ano todo!
Tá esquentando! Alguém tá quase lá!
Cruza os dedos e olha a cartela!
Mais uma bolinha pra enfeitar a árvore!
Bate o sino, pequenino!`.split('\n'),
  en: `Ho, ho, ho! Here comes another one!
Eyes down, everybody!
Put the cookie down and check your card!
Hot out of the oven!
Drum roll, please!
Special delivery from the North Pole!
Wake up, Grandpa! This could be yours!
Straight out of Santa's sack!
The reindeer picked this one!
This one came down the chimney!
Quiet in the snow globe!
Have you been good this year? Then here it is!
False bingo does the dishes!
One more bauble for the tree!
It's getting warm in here! Somebody is close!
Fingers crossed, mittens on!
The elves worked hard on this one!
Jingle all the way to this one!
Hold on to your Santa hats!
Roll up, roll up!`.split('\n'),
};
// Shouted over the victory music.
const WINS = {
  pt: `Bingo! Bingo! Bingo! Temos bingo na área!
É bingo, minha gente! Solta os fogos!
Bateu! Bateu! Pode parar tudo, que é bingo!
Olha o bingo aí, gente! Palmas! Palmas! Palmas!`.split('\n'),
  en: `Bingo! Bingo! Bingo! We have a winner!
That's a bingo! Let it snow!
Stop everything! Somebody got a bingo!
Bingo in the house! Give it up! Give it up!`.split('\n'),
};
for (const lang of ['pt', 'en']) if (JOKES[lang].length !== 75) throw new Error(`calls.js: ${lang} needs 75 jokes, has ${JOKES[lang].length}`);

// Numbers are spelled out: TTS models read words more reliably than digits.
const WORDS = {
  en: {
    small: 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '),
    tens: ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy'], join: '-',
  },
  pt: {
    small: 'zero um dois três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove'.split(' '),
    tens: ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta'], join: ' e ',
  },
};
function numberWords(n, lang) {
  const w = WORDS[lang];
  if (n < 20) return w.small[n];
  return w.tens[Math.floor(n / 10)] + (n % 10 ? w.join + w.small[n % 10] : '');
}
function plain(n, lang) {
  const letter = 'BINGO'[Math.floor((n - 1) / 15)];
  return lang === 'pt' ? `Letra ${letter}, número ${numberWords(n, lang)}.` : `Letter ${letter}, number ${numberWords(n, lang)}.`;
}
const joke = (n, lang) => `${JOKES[lang][n - 1]} ${plain(n, lang)}`;
// voiceIndex shifts the pick, so each voice cheers differently for the same ball
const cheer = (n, lang, voiceIndex) => `${CHEERS[lang][(n * 7 + voiceIndex * 5) % CHEERS[lang].length]} ${plain(n, lang)}`;
module.exports = { plain, joke, cheer, WINS };
