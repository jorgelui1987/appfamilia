'use strict';
/* Versiculo del dia: cambia automaticamente cada dia (Reina-Valera 1960). */
App.verses = (function () {
  const LIST = [
    ['Porque de tal manera amo Dios al mundo, que ha dado a su Hijo unigenito, para que todo aquel que en el cree, no se pierda, mas tenga vida eterna.', 'Juan 3:16'],
    ['Jehova es mi pastor; nada me faltara.', 'Salmos 23:1'],
    ['Todo lo puedo en Cristo que me fortalece.', 'Filipenses 4:13'],
    ['Fiate de Jehova de todo tu corazon, y no te apoyes en tu propia prudencia.', 'Proverbios 3:5'],
    ['Mas buscad primeramente el reino de Dios y su justicia, y todas estas cosas os seran anadidas.', 'Mateo 6:33'],
    ['Venid a mi todos los que estais trabajados y cargados, y yo os hare descansar.', 'Mateo 11:28'],
    ['Lampara es a mis pies tu palabra, y lumbrera a mi camino.', 'Salmos 119:105'],
    ['Y sabemos que a los que aman a Dios, todas las cosas les ayudan a bien.', 'Romanos 8:28'],
    ['Mira que te mando que te esfuerces y seas valiente; no temas ni desmayes, porque Jehova tu Dios estara contigo en dondequiera que vayas.', 'Josue 1:9'],
    ['Por nada esteis afanosos, sino sean conocidas vuestras peticiones delante de Dios en toda oracion y ruego, con accion de gracias.', 'Filipenses 4:6'],
    ['Echando toda vuestra ansiedad sobre el, porque el tiene cuidado de vosotros.', '1 Pedro 5:7'],
    ['Yo soy el camino, y la verdad, y la vida; nadie viene al Padre, sino por mi.', 'Juan 14:6'],
    ['El amor es sufrido, es benigno; el amor no tiene envidia, el amor no es jactancioso, no se envanece.', '1 Corintios 13:4'],
    ['Dios es nuestro amparo y fortaleza, nuestro pronto auxilio en las tribulaciones.', 'Salmos 46:1'],
    ['Pero los que esperan a Jehova tendran nuevas fuerzas; levantaran alas como las aguilas.', 'Isaias 40:31'],
    ['Porque por gracia sois salvos por medio de la fe; y esto no de vosotros, pues es don de Dios.', 'Efesios 2:8'],
    ['Encomienda a Jehova tu camino, y confia en el; y el hara.', 'Salmos 37:5'],
    ['Si confesamos nuestros pecados, el es fiel y justo para perdonar nuestros pecados, y limpiarnos de toda maldad.', '1 Juan 1:9'],
    ['Esforzaos y cobrad animo; no temais, ni tengais miedo de ellas, porque Jehova tu Dios es el que va contigo.', 'Deuteronomio 31:6'],
    ['Este es el dia que hizo Jehova; nos gozaremos y alegraremos en el.', 'Salmos 118:24'],
    ['Porque yo se los pensamientos que tengo acerca de vosotros, dice Jehova, pensamientos de paz, y no de mal, para daros el fin que esperais.', 'Jeremias 29:11'],
    ['La paz os dejo, mi paz os doy; yo no os la doy como el mundo la da. No se turbe vuestro corazon, ni tenga miedo.', 'Juan 14:27'],
    ['Estad siempre gozosos. Orad sin cesar. Dad gracias en todo.', '1 Tesalonicenses 5:16-18'],
    ['Clama a mi, y yo te respondere, y te ensenare cosas grandes y ocultas que tu no conoces.', 'Jeremias 33:3'],
    ['Bienaventurados los de limpio corazon, porque ellos veran a Dios.', 'Mateo 5:8'],
    ['Crea en mi, oh Dios, un corazon limpio, y renueva un espiritu recto dentro de mi.', 'Salmos 51:10'],
    ['Mirad cuan bueno y cuan delicioso es habitar los hermanos juntos en armonia.', 'Salmos 133:1'],
    ['Instruye al nino en su camino, y aun cuando fuere viejo no se apartara de el.', 'Proverbios 22:6'],
    ['Porque donde estan dos o tres congregados en mi nombre, alli estoy yo en medio de ellos.', 'Mateo 18:20'],
    ['Gustad, y ved que es bueno Jehova; dichoso el hombre que confia en el.', 'Salmos 34:8'],
    ['Sobre toda cosa guardada, guarda tu corazon; porque de el mana la vida.', 'Proverbios 4:23']
  ];

  function today() {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const day = Math.floor((now - start) / 86400000);
    return LIST[day % LIST.length];
  }

  function render() {
    const [text, ref] = today();
    const { esc } = App.ui;
    App.ui.$('#verse-card').innerHTML =
      '<p class="text-xs font-bold uppercase tracking-wider text-amber-300 mb-2"><i class="fa-solid fa-book-open mr-1"></i>Versiculo del dia</p>' +
      '<p class="verse-text text-lg leading-relaxed">"' + esc(text) + '"</p>' +
      '<div class="mt-3 flex items-center justify-between gap-2">' +
      '<p class="font-bold text-amber-300">' + esc(ref) + '</p>' +
      '<div class="flex gap-1.5">' +
      '<button type="button" id="verse-read" class="text-xs font-bold bg-white/10 hover:bg-white/20 rounded-lg px-3 py-1.5"><i class="fa-solid fa-book-open mr-1"></i>Leer</button>' +
      '<button type="button" id="verse-share" class="text-xs font-bold bg-white/10 hover:bg-white/20 rounded-lg px-3 py-1.5"><i class="fa-solid fa-share-nodes mr-1"></i>Compartir</button></div></div>';
    App.ui.$('#verse-read').addEventListener('click', () => App.bible.openRef(ref));
    App.ui.$('#verse-share').addEventListener('click', () => {
      const msg = '"' + text + '" — ' + ref;
      if (navigator.share) navigator.share({ text: msg }).catch(() => {});
      else navigator.clipboard.writeText(msg).then(() => App.ui.toast('Versiculo copiado'));
    });
  }

  return { render, today };
})();
