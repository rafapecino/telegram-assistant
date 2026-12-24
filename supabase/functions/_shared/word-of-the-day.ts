// La palabra del día: una palabra en desuso y enrevesada, de las que casi nadie ha oído. Nada de coloquialismos ni de
// palabras graciosas: lo pidió así el usuario. Sale de una lista propia, sin modelo ni servicios externos, para que
// nadie invente definiciones. Los significados y los ejemplos están escritos con palabras nuestras (no copiados de
// ningún diccionario). Antes de añadir una, se comprueba en un diccionario que existe y qué significa; las de ahora se
// contrastaron con el Wikcionario en español y con su frecuencia de uso, que en la mayoría es nula.

export const WORD_INTENT_FORMAT =
  'La palabra del día, una palabra curiosa para aprender ("¿cuál es la palabra del día?"): {"intent": "word_of_day"}.';

export type WordRequest = { kind: "word_of_day" };

export interface WordOfTheDay {
  word: string;
  meaning: string;
  example: string;
}

export const WORDS: readonly WordOfTheDay[] = [
  {
    word: "nictálope",
    meaning: "Que ve mejor de noche que de día.",
    example: "El búho es un cazador nictálope.",
  },
  {
    word: "conticinio",
    meaning: "Hora de la noche en la que todo está en silencio.",
    example: "Solo escribía en el conticinio, cuando dormía hasta el perro.",
  },
  {
    word: "atrabiliario",
    meaning: "De carácter agrio, violento y cambiante.",
    example: "Nadie quería trabajar con un jefe tan atrabiliario.",
  },
  {
    word: "conmixtión",
    meaning: "Mezcla de cosas distintas.",
    example: "El juez apreció una conmixtión de los bienes de ambos socios.",
  },
  {
    word: "zalema",
    meaning: "Reverencia humilde en señal de sumisión.",
    example: "Se retiró entre zalemas y sin dar la espalda.",
  },
  {
    word: "dolicocéfalo",
    meaning: "De cráneo alargado, más largo que ancho.",
    example: "En la necrópolis apareció un cráneo dolicocéfalo.",
  },
  {
    word: "querulante",
    meaning: "Que se queja y reclama sin parar, convencido de que lo tratan injustamente.",
    example: "El juzgado conocía de sobra a aquel vecino querulante.",
  },
  {
    word: "protervo",
    meaning: "Perverso y obstinado en la maldad.",
    example: "El protervo consejero urdió la traición.",
  },
  {
    word: "venusto",
    meaning: "Hermoso y lleno de gracia.",
    example: "La escultura representa a una joven de rostro venusto.",
  },
  {
    word: "verecundia",
    meaning: "Vergüenza.",
    example: "Confesó su error con verecundia.",
  },
  {
    word: "mugrón",
    meaning: "Rama larga de la vid que se entierra para que dé una planta nueva.",
    example: "Enterraron un mugrón para cubrir el hueco de la hilera.",
  },
  {
    word: "nigérrimo",
    meaning: "Muy negro.",
    example: "Montaba un caballo nigérrimo.",
  },
  {
    word: "dicterio",
    meaning: "Dicho que insulta y provoca.",
    example: "Se cruzaron dicterios durante todo el pleno.",
  },
  {
    word: "etopeya",
    meaning: "Descripción del carácter y las costumbres de una persona.",
    example: "El capítulo empieza con una etopeya del protagonista.",
  },
  {
    word: "múrrino",
    meaning: "Dicho de un vaso antiguo, hecho de un material muy preciado en Roma.",
    example: "Nerón pagó una fortuna por una copa múrrina.",
  },
  {
    word: "repulgo",
    meaning: "Dobladillo de la ropa, o borde trenzado de una empanada.",
    example: "Remató la empanada con un repulgo perfecto.",
  },
  {
    word: "embaír",
    meaning: "Engañar a alguien haciéndole creer lo que no es.",
    example: "Consiguió embaír a medio pueblo con aquel negocio.",
  },
  {
    word: "hápax",
    meaning: "Palabra que aparece una sola vez en una lengua, en un autor o en un texto.",
    example: "El filólogo dedicó un año a descifrar aquel hápax.",
  },
  {
    word: "comendaticio",
    meaning: "Dicho de una carta, de recomendación.",
    example: "Se presentó en palacio con una carta comendaticia del obispo.",
  },
  {
    word: "logogrifo",
    meaning: "Acertijo que consiste en adivinar una palabra combinando sus letras.",
    example: "El periódico traía un logogrifo endiablado.",
  },
  {
    word: "fuliginoso",
    meaning: "Ennegrecido por el hollín o parecido a él.",
    example: "El tren entró en un túnel fuliginoso.",
  },
  {
    word: "noúmeno",
    meaning: "En filosofía, la cosa en sí, más allá de lo que percibimos.",
    example: "Kant sostiene que el noúmeno no se puede conocer.",
  },
  {
    word: "gestatorio",
    meaning: "Que ha de llevarse en brazos o a hombros.",
    example: "El papa entró en la basílica en la silla gestatoria.",
  },
  {
    word: "caliginoso",
    meaning: "Oscuro, denso y lleno de niebla.",
    example: "Zarparon en un amanecer caliginoso.",
  },
  {
    word: "erubescencia",
    meaning: "Rubor, vergüenza que sube a la cara.",
    example: "No pudo ocultar su erubescencia al oír el elogio.",
  },
  {
    word: "turiferario",
    meaning: "Quien lleva el incensario; en sentido figurado, adulador.",
    example: "El dictador vivía rodeado de turiferarios.",
  },
  {
    word: "derrelicto",
    meaning: "Barco u objeto abandonado en el mar.",
    example: "El radar detectó un derrelicto a veinte millas de la costa.",
  },
  {
    word: "penígero",
    meaning: "Que tiene alas o plumas.",
    example: "En el friso aparece un caballo penígero.",
  },
  {
    word: "estólido",
    meaning: "Falto por completo de razón y entendimiento.",
    example: "Respondió con una mirada estólida.",
  },
  {
    word: "parénesis",
    meaning: "Exhortación o amonestación a obrar bien.",
    example: "El discurso terminó con una parénesis a los jóvenes.",
  },
  {
    word: "mixtifori",
    meaning: "Mezcla confusa de cosas muy distintas.",
    example: "El programa era un mixtifori de promesas y amenazas.",
  },
  {
    word: "serondo",
    meaning: "Dicho de un fruto, tardío.",
    example: "Recogieron los higos serondos ya en octubre.",
  },
  {
    word: "ataujía",
    meaning: "Labor de metal incrustado con esmaltes y oro, de tradición árabe.",
    example: "El puñal tenía la empuñadura de ataujía.",
  },
  {
    word: "incuria",
    meaning: "Descuido, dejadez.",
    example: "El castillo se arruinó por la incuria de sus dueños.",
  },
  {
    word: "alectomancia",
    meaning: "Adivinación del futuro a partir del comportamiento de un gallo.",
    example: "Practicaban la alectomancia fijándose en qué granos picaba el gallo.",
  },
  {
    word: "fúlgido",
    meaning: "Que brilla con mucha intensidad.",
    example: "Un astro fúlgido asomó sobre los tejados.",
  },
  {
    word: "misoneísmo",
    meaning: "Rechazo de todo lo nuevo.",
    example: "Su misoneísmo le impedía tener teléfono.",
  },
  {
    word: "planetícola",
    meaning: "Supuesto habitante de un planeta que no es la Tierra.",
    example: "La novela narra el encuentro con un planetícola de Saturno.",
  },
  {
    word: "ínsito",
    meaning: "Propio de algo desde su origen e inseparable de ello.",
    example: "El riesgo es ínsito a cualquier inversión.",
  },
  {
    word: "múrice",
    meaning: "Caracol marino del que se sacaba la púrpura, y ese mismo color.",
    example: "El manto imperial se teñía con múrice.",
  },
  {
    word: "precito",
    meaning: "Condenado a las penas del infierno.",
    example: "El retablo muestra a los precitos entre llamas.",
  },
  {
    word: "plúmbeo",
    meaning: "De plomo; pesado como el plomo.",
    example: "Soportamos una conferencia plúmbea de tres horas.",
  },
  {
    word: "vezar",
    meaning: "Acostumbrar a alguien a algo.",
    example: "Hay que vezar a los niños a leer desde pequeños.",
  },
  {
    word: "succino",
    meaning: "Ámbar.",
    example: "El insecto quedó atrapado en una gota de succino.",
  },
  {
    word: "antuvión",
    meaning: "Golpe o acometida repentina.",
    example: "Lo derribó de un antuvión, sin mediar palabra.",
  },
  {
    word: "perlesía",
    meaning: "Parálisis o debilidad muscular acompañada de temblor.",
    example: "La perlesía le impedía sostener la pluma.",
  },
  {
    word: "ecuóreo",
    meaning: "Del mar.",
    example: "El poema describe un paisaje ecuóreo, todo espuma y sal.",
  },
  {
    word: "heteróclito",
    meaning: "Hecho de partes muy distintas, sin orden ni regla.",
    example: "El museo guarda una colección heteróclita de relojes y fósiles.",
  },
  {
    word: "acidia",
    meaning: "Pereza y desgana del ánimo.",
    example: "Combatía la acidia de las tardes con largos paseos.",
  },
  {
    word: "bahorrina",
    meaning: "Conjunto de cosas sucias mezcladas con agua; porquería.",
    example: "La riada dejó el sótano lleno de bahorrina.",
  },
  {
    word: "valetudinario",
    meaning: "Enfermizo, delicado de salud, sobre todo por la edad.",
    example: "El valetudinario monarca apenas salía de palacio.",
  },
  {
    word: "anfractuoso",
    meaning: "Lleno de quiebros, entrantes y desigualdades; dicho de un terreno, escarpado y difícil.",
    example: "Avanzaron despacio por un desfiladero anfractuoso.",
  },
  {
    word: "exornar",
    meaning: "Adornar, sobre todo el lenguaje.",
    example: "Exornaba sus cartas con citas en latín.",
  },
  {
    word: "arrequive",
    meaning: "Adorno o labor que se ponía en el borde de un vestido.",
    example: "El traje llevaba un arrequive bordado en oro.",
  },
  {
    word: "undívago",
    meaning: "Que ondea y se mueve como las olas.",
    example: "Miraba el trigo undívago desde la ventanilla.",
  },
  {
    word: "adjutorio",
    meaning: "Ayuda, auxilio.",
    example: "Pidió adjutorio a sus vecinos para levantar la tapia.",
  },
  {
    word: "estilicidio",
    meaning: "Caída de un líquido gota a gota.",
    example: "El estilicidio del grifo no le dejó dormir.",
  },
  {
    word: "aurívoro",
    meaning: "Codicioso de oro.",
    example: "Un tropel aurívoro invadió el valle al saberse del yacimiento.",
  },
  {
    word: "ludibrio",
    meaning: "Burla cruel, escarnio.",
    example: "El tratado fue el ludibrio de toda Europa.",
  },
  {
    word: "lanuginoso",
    meaning: "Cubierto de pelusa o de vello muy fino.",
    example: "El fruto tiene una piel lanuginosa.",
  },
  {
    word: "ignavia",
    meaning: "Pereza, dejadez y flojedad de ánimo.",
    example: "La reforma se perdió por la ignavia de todos.",
  },
  {
    word: "ahelear",
    meaning: "Poner algo amargo como la hiel.",
    example: "Los celos ahelearon sus últimos años.",
  },
  {
    word: "exutorio",
    meaning: "Úlcera que se mantenía abierta a propósito para que supurase, como remedio.",
    example: "El cirujano le abrió un exutorio en el brazo.",
  },
  {
    word: "lancinante",
    meaning: "Dicho de un dolor, muy agudo, como una puñalada.",
    example: "Sintió un dolor lancinante en el costado.",
  },
  {
    word: "orífice",
    meaning: "Artesano que trabaja el oro.",
    example: "Encargaron la corona a un orífice florentino.",
  },
  {
    word: "opimo",
    meaning: "Rico, abundante, fértil.",
    example: "La campaña dejó frutos opimos.",
  },
  {
    word: "monomaquia",
    meaning: "Duelo de uno contra uno.",
    example: "Los ejércitos acordaron resolver la guerra con una monomaquia.",
  },
  {
    word: "aerívoro",
    meaning: "Que se alimenta de aire, como se creía del camaleón.",
    example: "Los antiguos tenían al camaleón por animal aerívoro.",
  },
  {
    word: "esplín",
    meaning: "Melancolía y hastío de la vida.",
    example: "El esplín de aquel invierno le inspiró sus mejores versos.",
  },
  {
    word: "abigeo",
    meaning: "Ladrón de ganado.",
    example: "Los pastores atraparon al abigeo antes del alba.",
  },
  {
    word: "efélide",
    meaning: "Peca de la piel.",
    example: "Con el sol de julio se le llenó la nariz de efélides.",
  },
  {
    word: "insipiente",
    meaning: "Falto de sabiduría o de juicio.",
    example: "Solo un insipiente firmaría sin leer.",
  },
  {
    word: "pudibundo",
    meaning: "Que muestra un pudor exagerado.",
    example: "La censura, pudibunda, tapó la estatua con una sábana.",
  },
  {
    word: "inverecundo",
    meaning: "Que no tiene vergüenza.",
    example: "Mintió con un aplomo inverecundo.",
  },
  {
    word: "subitáneo",
    meaning: "Que ocurre de repente.",
    example: "Un cambio subitáneo del viento volcó la barca.",
  },
  {
    word: "ecdótica",
    meaning: "Disciplina que busca la mejor forma de editar un texto antiguo.",
    example: "La ecdótica le enseñó a comparar manuscritos.",
  },
  {
    word: "logomaquia",
    meaning: "Discusión sobre las palabras y no sobre el fondo del asunto.",
    example: "El debate acabó en pura logomaquia.",
  },
  {
    word: "connubio",
    meaning: "Matrimonio.",
    example: "Las dos familias celebraron el connubio con tres días de fiesta.",
  },
  {
    word: "perspicuo",
    meaning: "Claro, transparente; que se explica de forma que se entiende.",
    example: "Escribía en un estilo perspicuo, sin una frase oscura.",
  },
  {
    word: "fámulo",
    meaning: "Criado, sirviente.",
    example: "Un fámulo del colegio encendía las lámparas.",
  },
  {
    word: "tósigo",
    meaning: "Veneno; también, angustia muy grande.",
    example: "Mezclaron el tósigo con el vino del rey.",
  },
  {
    word: "antífrasis",
    meaning: "Figura que nombra algo con palabras que dicen lo contrario.",
    example: "Llamar «Pulgarcito» a un gigante es una antífrasis.",
  },
  {
    word: "alígero",
    meaning: "Que tiene alas o se mueve con mucha rapidez.",
    example: "El mensajero, alígero, cruzó la ciudad en minutos.",
  },
  {
    word: "horrísono",
    meaning: "Que espanta por su sonido.",
    example: "Un estruendo horrísono sacudió el valle.",
  },
  {
    word: "fruir",
    meaning: "Gozar de algo.",
    example: "Se sentó a fruir del silencio de la tarde.",
  },
  {
    word: "ingurgitar",
    meaning: "Engullir, tragar.",
    example: "Ingurgitó la cena en tres minutos y volvió al trabajo.",
  },
  {
    word: "opilar",
    meaning: "Obstruir un conducto.",
    example: "El lodo acabó por opilar la cañería.",
  },
  {
    word: "lardoso",
    meaning: "Grasiento, pringoso.",
    example: "Se limpió las manos en un delantal lardoso.",
  },
  {
    word: "vesania",
    meaning: "Locura furiosa.",
    example: "En un arrebato de vesania quemó todos sus manuscritos.",
  },
  {
    word: "vulpino",
    meaning: "Propio del zorro o parecido a él.",
    example: "Lo recibió con una sonrisa vulpina.",
  },
  {
    word: "pugnaz",
    meaning: "Belicoso, inclinado a pelear.",
    example: "Era un polemista pugnaz e incansable.",
  },
  {
    word: "pávido",
    meaning: "Lleno de miedo.",
    example: "Avanzó pávido por el corredor a oscuras.",
  },
  {
    word: "rábula",
    meaning: "Abogado ignorante y charlatán.",
    example: "Perdió el pleito por confiar en un rábula.",
  },
  {
    word: "abarrisco",
    meaning: "En conjunto, todo junto y sin distinguir.",
    example: "Compró la cosecha abarrisco, sin mirar la calidad.",
  },
  {
    word: "alexifármaco",
    meaning: "Remedio contra el veneno.",
    example: "Vendía un alexifármaco contra la picadura de cualquier víbora.",
  },
  {
    word: "abluente",
    meaning: "Que lava, diluye o purifica.",
    example: "Aquella lluvia abluente dejó las calles como nuevas.",
  },
  {
    word: "licnobio",
    meaning: "Que hace de la noche día y vive con luz artificial.",
    example: "Trabajar en el turno de noche lo convirtió en licnobio.",
  },
  {
    word: "munífico",
    meaning: "Que da con enorme generosidad.",
    example: "Un donante munífico pagó la biblioteca entera.",
  },
  {
    word: "armígero",
    meaning: "Que viste o lleva armas.",
    example: "Un escudero armígero guardaba la entrada.",
  },
  {
    word: "tornátil",
    meaning: "Hecho a torno; también, que gira con facilidad o cambia de opinión.",
    example: "De ánimo tornátil, cada día defendía una cosa.",
  },
  {
    word: "erístico",
    meaning: "Que busca ganar la discusión más que encontrar la verdad.",
    example: "Era un maestro del arte erístico: siempre tenía la última palabra.",
  },
  {
    word: "acibarar",
    meaning: "Amargar; turbar la alegría de alguien.",
    example: "La noticia acibaró la celebración.",
  },
  {
    word: "columbino",
    meaning: "Propio de la paloma; cándido, sencillo.",
    example: "Lo miró con inocencia columbina.",
  },
  {
    word: "bustrófedon",
    meaning: "Escritura que va un renglón de izquierda a derecha y el siguiente al revés.",
    example: "La inscripción griega está grabada en bustrófedon.",
  },
  {
    word: "elato",
    meaning: "Altivo, soberbio.",
    example: "Entró elato, sin saludar a nadie.",
  },
  {
    word: "deletéreo",
    meaning: "Mortífero, venenoso; muy dañino.",
    example: "Alertaron del efecto deletéreo de aquel gas.",
  },
  {
    word: "dilúculo",
    meaning: "Última parte de la noche, justo antes del alba.",
    example: "Salieron al dilúculo para evitar el calor.",
  },
  {
    word: "ebúrneo",
    meaning: "De marfil, o blanco como el marfil.",
    example: "El retrato resalta la palidez ebúrnea de sus manos.",
  },
  {
    word: "onomancia",
    meaning: "Supuesta adivinación del destino de alguien por su nombre.",
    example: "La onomancia le auguraba riqueza, pero nunca llegó.",
  },
  {
    word: "aliacán",
    meaning: "Ictericia, color amarillento de la piel.",
    example: "El aliacán delataba su enfermedad del hígado.",
  },
  {
    word: "subrepción",
    meaning: "Ocultación de un hecho para conseguir algo que se habría negado.",
    example: "Anularon la licencia porque se obtuvo por subrepción.",
  },
  {
    word: "pandiculación",
    meaning: "Acción de estirarse al desperezarse.",
    example: "Tras una larga pandiculación, por fin se levantó.",
  },
  {
    word: "nequicia",
    meaning: "Maldad, perversidad.",
    example: "La crónica detalla la nequicia del tirano.",
  },
  {
    word: "vestiglo",
    meaning: "Monstruo fantástico y horrible.",
    example: "En los márgenes del mapa asomaban vestiglos marinos.",
  },
  {
    word: "ultílogo",
    meaning: "Texto que se pone al final de un libro ya terminado.",
    example: "En el ultílogo, el autor agradece la ayuda recibida.",
  },
  {
    word: "ornitomancia",
    meaning: "Adivinación a través del vuelo y el canto de las aves.",
    example: "Según la ornitomancia, un águila a la derecha era buen augurio.",
  },
  {
    word: "garlar",
    meaning: "Hablar mucho, sin pausa y sin discreción.",
    example: "Estuvieron garlando hasta que cerraron el local.",
  },
  {
    word: "tenebrario",
    meaning: "Candelabro triangular de quince velas que se usaba en Semana Santa.",
    example: "Apagaron una a una las velas del tenebrario.",
  },
  {
    word: "adumbrar",
    meaning: "Sombrear un dibujo o una pintura.",
    example: "El pintor adumbró el rostro para darle profundidad.",
  },
  {
    word: "cohonestar",
    meaning: "Dar apariencia de justo o razonable a algo que no lo es.",
    example: "Quiso cohonestar el despido con un informe amañado.",
  },
  {
    word: "intercadente",
    meaning: "Que tiene interrupciones o altibajos.",
    example: "El enfermo mostraba un pulso intercadente.",
  },
  {
    word: "cendal",
    meaning: "Tela de seda o lino muy fina y transparente.",
    example: "La niebla cubría el lago como un cendal.",
  },
  {
    word: "jorguín",
    meaning: "Hechicero.",
    example: "Decían en la aldea que el viejo era jorguín.",
  },
  {
    word: "primevo",
    meaning: "De los primeros tiempos; dicho de una persona, la de más edad de un grupo.",
    example: "El fósil procede de un océano primevo.",
  },
  {
    word: "vedija",
    meaning: "Mechón de lana o de pelo enredado.",
    example: "La oveja dejó una vedija enganchada en la alambrada.",
  },
  {
    word: "alacridad",
    meaning: "Alegría y prontitud de ánimo para hacer algo.",
    example: "Aceptó el encargo con alacridad.",
  },
  {
    word: "hebdomadario",
    meaning: "Semanal; también, religioso que oficia durante una semana.",
    example: "Dirigía un hebdomadario de provincias.",
  },
  {
    word: "tabífico",
    meaning: "Que consume y adelgaza el cuerpo.",
    example: "Padeció durante años un mal tabífico.",
  },
  {
    word: "arietino",
    meaning: "Parecido a la cabeza del carnero.",
    example: "La lámpara romana tiene un remate arietino.",
  },
  {
    word: "encomiástico",
    meaning: "Que alaba.",
    example: "Publicó una reseña encomiástica de la novela.",
  },
  {
    word: "sicofanta",
    meaning: "Calumniador, delator o impostor.",
    example: "Un sicofanta lo denunció a cambio de dinero.",
  },
  {
    word: "catacresis",
    meaning:
      "Uso de una palabra con otro sentido para nombrar algo que no tiene nombre propio, como «la hoja de la espada».",
    example: "Decir «las patas de la mesa» es una catacresis.",
  },
  {
    word: "ostugo",
    meaning: "Pizca, porción mínima de algo; también, rincón.",
    example: "No quedó ni un ostugo de pan.",
  },
  {
    word: "inope",
    meaning: "Pobre, indigente.",
    example: "Murió inope después de haber sido banquero.",
  },
  {
    word: "cecuciente",
    meaning: "Que se está quedando ciego.",
    example: "El pintor, ya cecuciente, trabajaba de memoria.",
  },
  {
    word: "gemebundo",
    meaning: "Que gime profundamente.",
    example: "Se oyó una voz gemebunda al fondo del pasillo.",
  },
  {
    word: "vagido",
    meaning: "Llanto del recién nacido.",
    example: "El primer vagido se oyó a medianoche.",
  },
  {
    word: "anagogía",
    meaning: "Sentido místico de los textos sagrados; también, elevación del alma hacia lo divino.",
    example: "El comentarista distingue entre la alegoría y la anagogía del pasaje.",
  },
  {
    word: "lucífugo",
    meaning: "Que huye de la luz.",
    example: "Bajo la piedra vivía un insecto lucífugo.",
  },
  {
    word: "espolique",
    meaning: "Criado que caminaba junto al caballo de su señor.",
    example: "El espolique llegó a la posada cubierto de barro.",
  },
  {
    word: "mefítico",
    meaning: "Dicho del aire o de un gas, dañino al respirarlo y maloliente.",
    example: "De la ciénaga subía un vapor mefítico.",
  },
  {
    word: "palinodia",
    meaning: "Retractación pública de lo que se había dicho.",
    example: "El ministro tuvo que entonar la palinodia.",
  },
  {
    word: "inconcuso",
    meaning: "Firme, sin duda ni contradicción posible.",
    example: "Para él era una verdad inconcusa.",
  },
  {
    word: "delicuescente",
    meaning: "Que absorbe la humedad del aire hasta deshacerse; dicho de un estilo, decadente y sin vigor.",
    example: "La crítica tachó su prosa de delicuescente.",
  },
  {
    word: "paremia",
    meaning: "Refrán, sentencia o proverbio.",
    example: "Reunió en un tomo dos mil paremias castellanas.",
  },
  {
    word: "mirífico",
    meaning: "Admirable, maravilloso.",
    example: "Prometía resultados miríficos en una semana.",
  },
  {
    word: "endecha",
    meaning: "Canción triste, casi siempre por la muerte de alguien.",
    example: "Las mujeres entonaron una endecha junto al río.",
  },
  {
    word: "somnílocuo",
    meaning: "Que habla mientras duerme.",
    example: "Compartir cuarto con un somnílocuo tiene sus sorpresas.",
  },
  {
    word: "inconcino",
    meaning: "Desordenado, sin armonía.",
    example: "Leyó un discurso inconcino y a trompicones.",
  },
  {
    word: "imbele",
    meaning: "Débil, incapaz de luchar o de defenderse.",
    example: "Atacaron una aldea imbele, sin murallas ni soldados.",
  },
  {
    word: "apotropaico",
    meaning: "Que aleja el mal o la mala suerte por medios mágicos.",
    example: "Colgaron en la puerta un ojo pintado con valor apotropaico.",
  },
  {
    word: "apoteca",
    meaning: "Botica, farmacia.",
    example: "El convento conserva la apoteca con sus tarros de loza.",
  },
  {
    word: "dilección",
    meaning: "Amor reflexivo y desinteresado.",
    example: "Hablaba de su maestro con verdadera dilección.",
  },
  {
    word: "intonso",
    meaning: "Que no se ha cortado el pelo; dicho de un libro, con los pliegos sin cortar.",
    example: "Encontró un ejemplar intonso, que nadie había leído.",
  },
  {
    word: "escaecer",
    meaning: "Perder las fuerzas, desfallecer.",
    example: "Empezó a escaecer a mitad de la subida.",
  },
  {
    word: "inulto",
    meaning: "Que queda sin venganza o sin castigo.",
    example: "El crimen permaneció inulto durante décadas.",
  },
  {
    word: "contumelia",
    meaning: "Injuria u ofensa que se dice a alguien a la cara.",
    example: "Soportó la contumelia sin levantar la voz.",
  },
  {
    word: "vulpeja",
    meaning: "Zorra, hembra del zorro.",
    example: "Una vulpeja rondaba el gallinero.",
  },
  {
    word: "frustráneo",
    meaning: "Que no produce el efecto que se buscaba.",
    example: "Tras varios intentos frustráneos, abandonó la negociación.",
  },
  {
    word: "parhelio",
    meaning: "Aparición de una imagen del Sol junto al Sol verdadero, reflejada en las nubes.",
    example: "Un parhelio hizo creer a los marineros que había dos soles.",
  },
  {
    word: "heresiarca",
    meaning: "Autor o cabecilla de una herejía.",
    example: "Al heresiarca lo desterraron con sus seguidores.",
  },
  {
    word: "noctívago",
    meaning: "Que anda vagando durante la noche.",
    example: "Se cruzaba siempre con los mismos noctívagos.",
  },
  {
    word: "arúspice",
    meaning: "Sacerdote romano que adivinaba el porvenir en las entrañas de los animales.",
    example: "El arúspice examinó el hígado y desaconsejó la batalla.",
  },
  {
    word: "laceria",
    meaning: "Miseria, pobreza extrema.",
    example: "Contó la laceria en la que había crecido.",
  },
  {
    word: "sáxeo",
    meaning: "De piedra.",
    example: "Quedó en pie un muro sáxeo, comido por la hiedra.",
  },
  {
    word: "entimema",
    meaning: "Razonamiento que se calla una de sus premisas porque se da por sabida.",
    example: "«Es humano, luego se equivoca» es un entimema.",
  },
  {
    word: "apropincuarse",
    meaning: "Acercarse, ponerse cerca.",
    example: "Se apropincuó a la mesa del director con cautela.",
  },
  {
    word: "perficiente",
    meaning: "Que perfecciona.",
    example: "Confiaba en el efecto perficiente de la práctica diaria.",
  },
  {
    word: "gliptoteca",
    meaning: "Museo o colección de esculturas o de piedras grabadas.",
    example: "Pasaron la mañana en la gliptoteca de Múnich.",
  },
  {
    word: "psitacismo",
    meaning: "Repetición de palabras que no se entienden, como un loro.",
    example: "Aprobar así, de memoria, es puro psitacismo.",
  },
  {
    word: "denegrido",
    meaning: "De color que tira a negro.",
    example: "El techo de la cocina estaba denegrido por el humo.",
  },
  {
    word: "fautor",
    meaning: "Quien ayuda o favorece a otro, sobre todo en algo malo.",
    example: "Lo condenaron como fautor del motín.",
  },
  {
    word: "vulnerario",
    meaning: "Que cura las heridas.",
    example: "Preparó un ungüento vulnerario con hierbas del monte.",
  },
  {
    word: "eutrapelia",
    meaning: "Virtud de divertirse con moderación.",
    example: "Defendía la eutrapelia: reír, pero sin perder la medida.",
  },
  {
    word: "sesquipedal",
    meaning: "De pie y medio de largo; dicho de una palabra, larguísima.",
    example: "Su discurso estaba plagado de términos sesquipedales.",
  },
  {
    word: "batología",
    meaning: "Repetición de palabras molesta y sin motivo.",
    example: "Si quitas la batología, el informe cabe en una página.",
  },
  {
    word: "flébil",
    meaning: "Digno de llanto; lloroso, lamentable.",
    example: "Se despidió con voz flébil.",
  },
  {
    word: "sapidez",
    meaning: "Cualidad de tener sabor.",
    example: "El tomate de invierno carece de sapidez.",
  },
  {
    word: "latréutico",
    meaning: "Relativo a la adoración que se da solo a Dios.",
    example: "El himno tiene un claro carácter latréutico.",
  },
  {
    word: "parresia",
    meaning: "Libertad y franqueza total al hablar.",
    example: "Se dirigió al rey con una parresia temeraria.",
  },
  {
    word: "sitibundo",
    meaning: "Sediento.",
    example: "Los caminantes llegaron sitibundos a la fuente.",
  },
  {
    word: "flabelífero",
    meaning: "El que llevaba y agitaba un gran abanico en las ceremonias.",
    example: "Dos flabelíferos escoltaban el trono.",
  },
  {
    word: "excerta",
    meaning: "Colección de fragmentos; extracto.",
    example: "Preparó una excerta de los mejores pasajes.",
  },
  {
    word: "pulverulento",
    meaning: "En forma de polvo o cubierto de él.",
    example: "Abrió un archivo pulverulento que nadie tocaba desde la guerra.",
  },
  {
    word: "quididad",
    meaning: "Esencia de una cosa, lo que hace que sea lo que es.",
    example: "Los escolásticos discutían sobre la quididad del alma.",
  },
  {
    word: "facundia",
    meaning: "Facilidad y abundancia de palabra.",
    example: "Con su facundia convencía a cualquier auditorio.",
  },
  {
    word: "oscular",
    meaning: "Besar.",
    example: "El peregrino osculó la piedra del santuario.",
  },
  {
    word: "morigerado",
    meaning: "De costumbres moderadas y buena crianza.",
    example: "Llevaba una vida morigerada, sin excesos.",
  },
  {
    word: "diaforético",
    meaning: "Que hace sudar.",
    example: "Le recetaron una infusión diaforética para bajar la fiebre.",
  },
  {
    word: "jitanjáfora",
    meaning: "Texto sin sentido que gusta solo por cómo suena.",
    example: "El poeta cerró el recital con una jitanjáfora.",
  },
  {
    word: "albugíneo",
    meaning: "Completamente blanco.",
    example: "El médico examinó el tejido albugíneo del ojo.",
  },
  {
    word: "maguer",
    meaning: "Aunque; a pesar de. Es voz antigua.",
    example: "«Maguer sea noche, partiremos», dijo el caballero.",
  },
  {
    word: "abstergente",
    meaning: "Que limpia una herida o una superficie de suciedad y materia infectada.",
    example: "El médico aplicó un líquido abstergente antes de vendar la herida.",
  },
  {
    word: "hopalanda",
    meaning: "Vestidura grande, amplia y pomposa.",
    example: "Apareció envuelto en una hopalanda de terciopelo.",
  },
  {
    word: "coccíneo",
    meaning: "De color púrpura o escarlata.",
    example: "El cardenal lucía un manto coccíneo.",
  },
  {
    word: "antiperístasis",
    meaning: "Acción de dos cualidades opuestas en la que una aviva la fuerza de la otra.",
    example: "Los antiguos explicaban el granizo de verano por antiperístasis.",
  },
  {
    word: "bisunto",
    meaning: "Sucio, sobado y grasiento.",
    example: "Llevaba un sombrero bisunto que había heredado.",
  },
  {
    word: "redargüir",
    meaning: "Volver un argumento contra quien lo ha usado.",
    example: "Le redarguyó con sus propias cifras.",
  },
  {
    word: "apodíctico",
    meaning: "Demostrado de forma necesaria, que no admite discusión.",
    example: "Presentó su conclusión como un juicio apodíctico.",
  },
  {
    word: "papahígo",
    meaning: "Gorro de paño que cubre el cuello y parte de la cara.",
    example: "Los pastores se protegían de la ventisca con un papahígo.",
  },
  {
    word: "fucilar",
    meaning: "Relampaguear sin que se oiga trueno; brillar a destellos.",
    example: "A lo lejos fucilaba sobre la sierra.",
  },
  {
    word: "pediluvio",
    meaning: "Baño de pies que se toma como remedio.",
    example: "El balneario ofrecía pediluvios de agua sulfurosa.",
  },
  {
    word: "estulto",
    meaning: "Necio, tonto.",
    example: "Fue una decisión estulta que salió carísima.",
  },
  {
    word: "cuestuoso",
    meaning: "Que produce ganancia.",
    example: "Dejó la poesía por un oficio más cuestuoso.",
  },
  {
    word: "zahareño",
    meaning: "Arisco, intratable; dicho de un ave, difícil de domesticar.",
    example: "Con los años se volvió zahareño y dejó de recibir visitas.",
  },
  {
    word: "epicedio",
    meaning: "Poema que se recitaba ante el cadáver de una persona, o que llora a un muerto.",
    example: "Compuso un epicedio para el funeral de su amigo.",
  },
];

/** Un día distinto cada vez y todos los días iguales para el panel y para Telegram: no hay azar ni repeticiones seguidas. */
export function wordForDate(date: string): WordOfTheDay {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new Error(`Fecha no válida para la palabra del día: ${date}`);
  const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  return WORDS[dayNumber % WORDS.length];
}

export function formatWordOfTheDay(entry: WordOfTheDay): string {
  return `La palabra de hoy es «${entry.word}».\n${entry.meaning}\nEjemplo: ${entry.example}`;
}

export function parseWordRequest(): WordRequest {
  return { kind: "word_of_day" };
}
