// La palabra del día: una palabra curiosa, rara o divertida para aprender. Sale de una lista propia, sin modelo ni
// servicios externos, para que nadie invente definiciones. Los significados y los ejemplos están escritos con palabras
// nuestras (no copiados de ningún diccionario). Antes de añadir una, se comprueba en el Diccionario de la lengua
// española (dle.rae.es) que existe y qué significa; se prefieren las poco usadas.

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
    word: "escarapela",
    meaning: "Lazo de cintas de colores que se lleva como distintivo.",
    example: "Llevaba una escarapela en la solapa para que lo reconocieran.",
  },
  {
    word: "tremolina",
    meaning: "Bulla y confusión de voces de gente que grita, enreda o riñe.",
    example: "Perdió el equipo de casa y se armó la tremolina.",
  },
  {
    word: "mindundi",
    meaning: "Persona insignificante, sin poder ni influencia.",
    example: "Quien se queja de eso no es un mindundi cualquiera.",
  },
  {
    word: "chulapo",
    meaning: "Madrileño castizo, con su gorra y su pañuelo.",
    example: "Para San Isidro vistieron a los niños de chulapos.",
  },
  {
    word: "cuitado",
    meaning: "Desdichado, afligido por sus penas.",
    example: "El pobre cuitado no sabía a quién contarle sus problemas.",
  },
  {
    word: "bizarro",
    meaning: "Valiente y airoso; no significa «raro», aunque se confunda con el inglés.",
    example: "El caballero bizarro cargó contra el dragón.",
  },
  {
    word: "soliviantar",
    meaning: "Inquietar o irritar a alguien, o inducirlo a rebelarse.",
    example: "El anuncio soliviantó a toda la plantilla.",
  },
  {
    word: "barahúnda",
    meaning: "Confusión grande, con mucho ruido y desorden.",
    example: "En el mercado había una barahúnda de voces y empujones.",
  },
  {
    word: "fulero",
    meaning: "Falso, embustero o charlatán y sin seso.",
    example: "No te fíes de él: es un fulero de cuidado.",
  },
  {
    word: "pelagatos",
    meaning: "Persona insignificante, sin posición ni importancia.",
    example: "No te dejes humillar por un pelagatos cualquiera.",
  },
  {
    word: "diantre",
    meaning: "Forma suave de decir «diablo» para mostrar sorpresa o enfado.",
    example: "¡Diantre, que se me ha pasado la hora!",
  },
  {
    word: "trapisonda",
    meaning: "Embrollo, enredo; también, riña con jaleo.",
    example: "Se metió en una trapisonda por no leer el contrato.",
  },
  {
    word: "botarate",
    meaning: "Persona alocada y de poco juicio.",
    example: "El botarate de mi primo apostó el sueldo a un caballo con nombre gracioso.",
  },
  {
    word: "sarao",
    meaning: "Fiesta nocturna con música y baile.",
    example: "Hubo un sarao en el casino hasta que salió el sol.",
  },
  {
    word: "chafallo",
    meaning: "Remiendo mal hecho; también, borrón en un escrito.",
    example: "El arreglo del grifo fue un chafallo.",
  },
  {
    word: "espetera",
    meaning: "Tabla con ganchos para colgar utensilios de cocina.",
    example: "De la espetera colgaban cazos de todos los tamaños.",
  },
  {
    word: "tremebundo",
    meaning: "Espantoso, que hace temblar.",
    example: "Se oyó un trueno tremebundo.",
  },
  {
    word: "cuita",
    meaning: "Aflicción o desventura que se cuenta a alguien.",
    example: "Me contó sus cuitas mientras tomábamos un café.",
  },
  {
    word: "matasanos",
    meaning: "Médico malo; se dice en broma.",
    example: "El matasanos que me atendió me recetó caramelos.",
  },
  {
    word: "fruslería",
    meaning: "Cosa de poco valor o importancia.",
    example: "En el bazar vendían fruslerías de todo tipo.",
  },
  {
    word: "dicharachero",
    meaning: "Hablador y con salidas graciosas.",
    example: "El camarero, muy dicharachero, nos hizo reír todo el desayuno.",
  },
  {
    word: "gurripato",
    meaning: "Persona pazguata; poco usado.",
    example: "Eres un gurripato: te lo han vuelto a colar.",
  },
  {
    word: "brebaje",
    meaning: "Bebida de ingredientes desagradables o de aspecto raro.",
    example: "Se tomó un brebaje de hierbas y no se quejó.",
  },
  {
    word: "tarumba",
    meaning: "En la expresión «volverse tarumba»: quedar atolondrado y confuso.",
    example: "Con tanto ruido me estoy volviendo tarumba.",
  },
  {
    word: "chisgarabís",
    meaning: "Persona, a menudo joven, algo arrogante y de poca formalidad.",
    example: "Un chisgarabís sin oficio nos dio lecciones.",
  },
  {
    word: "zipizape",
    meaning: "Riña ruidosa, a veces con golpes.",
    example: "Como nos pillen, se va a armar un zipizape.",
  },
  {
    word: "abstruso",
    meaning: "De difícil comprensión.",
    example: "El libro era tan abstruso que lo dejé en la página tres.",
  },
  {
    word: "bigardo",
    meaning: "Holgazán y perezoso.",
    example: "El bigardo del vecino se pasa el día tumbado.",
  },
  {
    word: "mamotreto",
    meaning: "Objeto grande y de poca utilidad.",
    example: "¡Menudo mamotreto de armario, y encima no cabe nada!",
  },
  {
    word: "baladronada",
    meaning: "Lo que dice o hace quien presume de valiente sin serlo.",
    example: "Sus amenazas fueron pura baladronada.",
  },
  {
    word: "agorero",
    meaning: "Que anuncia males o desgracias, pesimista.",
    example: "No seas agorero: saldrá bien.",
  },
  {
    word: "jeremías",
    meaning: "Persona que se lamenta continuamente.",
    example: "No seas jeremías: no ha llovido tanto.",
  },
  {
    word: "mequetrefe",
    meaning: "Persona entrometida y de poco provecho.",
    example: "Se nos pegó un mequetrefe que hablaba por los codos.",
  },
  {
    word: "cantamañanas",
    meaning: "Persona informal, fantasiosa e irresponsable, que no merece crédito.",
    example: "No le prestes dinero a ese cantamañanas.",
  },
  {
    word: "catacaldos",
    meaning: "Persona entrometida; también, quien empieza muchas cosas y no acaba ninguna.",
    example: "Es un catacaldos: ha empezado cuatro cursos y no ha terminado ninguno.",
  },
  {
    word: "andurrial",
    meaning: "Lugar apartado, fuera de camino; se usa más en plural.",
    example: "Nos perdimos por unos andurriales sin cobertura.",
  },
  {
    word: "mostrenco",
    meaning: "Ignorante y torpe para aprender; también, grueso y pesado.",
    example: "No me hagas caso, que soy un mostrenco para los idiomas.",
  },
  {
    word: "quincalla",
    meaning: "Objetos de metal de poco valor, como bisutería o dedales.",
    example: "En el rastro vendían quincalla de todo tipo.",
  },
  {
    word: "entelequia",
    meaning: "Cosa irreal, solo imaginada.",
    example: "La igualdad perfecta es una entelequia.",
  },
  {
    word: "perifollo",
    meaning: "Planta aromática; en plural, adornos excesivos o de mal gusto.",
    example: "Con tanto colgante y tanto perifollo iba hecha un árbol de Navidad.",
  },
  {
    word: "fantoche",
    meaning: "Muñeco grotesco movido por hilos; también, persona vanidosa y ridícula.",
    example: "El director era un fantoche que se creía importante.",
  },
  {
    word: "tunante",
    meaning: "Pícaro y bribón.",
    example: "Ese tunante me ha ganado la partida haciendo trampas.",
  },
  {
    word: "chambra",
    meaning: "Blusa corta, de poco adorno, que se llevaba sobre la camisa.",
    example: "La abuela guardaba una chambra de lino en el baúl.",
  },
  {
    word: "azacán",
    meaning: "Que se ocupa de trabajos duros y humildes; también, aguador.",
    example: "Fue azacán toda la vida y nunca se quejó.",
  },
  {
    word: "farfullar",
    meaning: "Hablar muy deprisa y atropelladamente.",
    example: "Se fue enfadado y farfullando algo que no entendí.",
  },
  {
    word: "zarandajas",
    meaning: "Cosas menudas, de poca importancia.",
    example: "Déjate de zarandajas y habla sin rodeos.",
  },
  {
    word: "hontanar",
    meaning: "Sitio donde nacen manantiales.",
    example: "Subimos hasta un hontanar de agua helada.",
  },
  {
    word: "pindonguear",
    meaning: "Andar de un sitio a otro sin necesidad ni provecho.",
    example: "Nos pasamos el sábado pindongueando por el centro.",
  },
  {
    word: "lerdo",
    meaning: "Tardo y torpe para entender o hacer algo.",
    example: "Fui un lerdo y no vi la trampa hasta que fue tarde.",
  },
  {
    word: "fementido",
    meaning: "Falso, traidor, que no cumple lo que promete; palabra culta y antigua.",
    example: "Aquel fementido socio se llevó la caja.",
  },
  {
    word: "diletante",
    meaning: "Aficionado a un arte o saber que lo cultiva por gusto y sin demasiada seriedad.",
    example: "Pinta como diletante: solo los domingos.",
  },
  {
    word: "verbigracia",
    meaning: "Por ejemplo.",
    example: "Hay frutas rojas, verbigracia, la fresa y la cereza.",
  },
  {
    word: "deslenguado",
    meaning: "Mal hablado, que suelta lo que no debe.",
    example: "Es tan deslenguado que no lo invitan a las bodas.",
  },
  {
    word: "tontaina",
    meaning: "Persona tonta, dicho con tono cariñoso o burlón.",
    example: "Anda, tontaina, que te has dejado el paraguas.",
  },
  {
    word: "pitanza",
    meaning: "Ración diaria de comida o de dinero.",
    example: "Esperaban la pitanza con el plato en la mano.",
  },
  {
    word: "cicatero",
    meaning: "Mezquino que escatima lo que debe dar.",
    example: "Fue tan cicatero que no dejó ni propina.",
  },
  {
    word: "nefelibata",
    meaning: "Persona soñadora que vive en las nubes, sin darse cuenta de la realidad.",
    example: "Es un nefelibata: se le quema la comida por mirar el cielo.",
  },
  {
    word: "trapacero",
    meaning: "Que engaña con astucias y mentiras.",
    example: "Un vendedor trapacero me quiso colocar un reloj de plástico como si fuera de oro.",
  },
  {
    word: "chirigota",
    meaning: "Grupo de carnaval que canta canciones de humor; también, broma.",
    example: "La chirigota de este año fue la mejor.",
  },
  {
    word: "perendengue",
    meaning: "Adorno de poco valor, sobre todo un pendiente.",
    example: "Llevaba unos perendengues que tintineaban al andar.",
  },
  {
    word: "apolillado",
    meaning: "Rancio o anticuado; también, comido por las polillas.",
    example: "Tiene ideas apolilladas sobre el trabajo.",
  },
  {
    word: "carcamal",
    meaning: "Persona anciana y achacosa; despectivo, a veces dicho en broma.",
    example: "Ni jubilado voy a ser un carcamal.",
  },
  {
    word: "mentecato",
    meaning: "Tonto y falto de juicio.",
    example: "Hay que ser mentecato para meter el móvil en la sopa.",
  },
  {
    word: "regüeldo",
    meaning: "Eructo.",
    example: "Soltó un regüeldo y se hizo un silencio incómodo.",
  },
  {
    word: "cachazudo",
    meaning: "Tranquilo, lento y sin prisa.",
    example: "Es tan cachazudo que cruza la calle a paso de tortuga.",
  },
  {
    word: "jofaina",
    meaning: "Vasija ancha y poco profunda para lavarse las manos y la cara.",
    example: "Se lavó en una jofaina de porcelana.",
  },
  {
    word: "nonada",
    meaning: "Cosa de valor insignificante.",
    example: "Para lo que ha costado, es una nonada.",
  },
  {
    word: "belitre",
    meaning: "Pícaro y ruin.",
    example: "Ese belitre me vendió una bicicleta sin frenos.",
  },
  {
    word: "bergante",
    meaning: "Pícaro y sinvergüenza, muchas veces dicho con cariño.",
    example: "¡Bergante, que te has comido mi trozo de roscón!",
  },
  {
    word: "desopilante",
    meaning: "Que da muchísima risa.",
    example: "La función fue desopilante: me dolía la barriga de reír.",
  },
  {
    word: "bisoño",
    meaning: "Nuevo e inexperto en un oficio o arte.",
    example: "Cometió los errores propios de un bisoño.",
  },
  {
    word: "papanatas",
    meaning: "Persona simple y crédula, fácil de engañar.",
    example: "Se quedó mirando el truco como un papanatas.",
  },
  {
    word: "chafarrinón",
    meaning: "Mancha o borrón que estropea una superficie.",
    example: "El niño dejó el mantel lleno de chafarrinones de rotulador.",
  },
  {
    word: "tragaldabas",
    meaning: "Persona que come muchísimo.",
    example: "Eres un tragaldabas: te has zampado la fuente entera.",
  },
  {
    word: "peloteo",
    meaning: "Intercambio de pelotas; coloquialmente, adulación interesada.",
    example: "Tanto peloteo al jefe acabó cansando.",
  },
  {
    word: "esmirriado",
    meaning: "Flaco y consumido.",
    example: "Era un gato esmirriado, pero comía por tres.",
  },
  {
    word: "bochinche",
    meaning: "Tumulto, barullo o alboroto.",
    example: "Con el bochinche del patio no pude dormir.",
  },
  {
    word: "chanfaina",
    meaning: "Guiso antiguo hecho con vísceras picadas.",
    example: "En la matanza preparaban una chanfaina que se olía desde la plaza.",
  },
  {
    word: "aquelarre",
    meaning: "Reunión nocturna de brujas y brujos; por extensión, un jaleo enorme.",
    example: "En la cocina había un aquelarre de ollas, gritos y humo.",
  },
  {
    word: "mandria",
    meaning: "Apocado, inútil y de poco valor; se usa con desprecio.",
    example: "No seas mandria y di lo que piensas.",
  },
  {
    word: "emberrenchinarse",
    meaning: "Enfadarse mucho, sobre todo un niño, con rabieta incluida.",
    example: "Se emberrenchinó porque no le dejaban ver más dibujos.",
  },
  {
    word: "pintamonas",
    meaning: "Pintor de poca habilidad.",
    example: "Dibujaba tan mal que lo llamaban pintamonas.",
  },
  {
    word: "estrambótico",
    meaning: "Extravagante y sin orden ni concierto.",
    example: "Montó un plan estrambótico para cruzar la ciudad en patinete.",
  },
  {
    word: "chamarilero",
    meaning: "Persona que compra y vende objetos usados y trastos viejos.",
    example: "Un chamarilero del rastro me compró la mesa.",
  },
  {
    word: "pazguato",
    meaning: "Simple, que se pasma de todo lo que ve u oye.",
    example: "No seas pazguato: es un truco de magia, no un milagro.",
  },
  {
    word: "chiribitas",
    meaning: "Partículas que parecen flotar ante los ojos y ofuscan la vista; también, chispas y margaritas.",
    example: "Se levantó de golpe y vio chiribitas.",
  },
  {
    word: "jauja",
    meaning: "Lugar o situación ideal de abundancia y prosperidad.",
    example: "Para un goloso, aquella pastelería era jauja.",
  },
  {
    word: "carpetovetónico",
    meaning: "Muy apegado a lo más tradicional y casposo de España.",
    example: "Tenía ideas carpetovetónicas sobre cómo debe ser una tortilla.",
  },
  {
    word: "chuscada",
    meaning: "Dicho o hecho gracioso de una persona chusca.",
    example: "Soltó una chuscada y se rieron todos.",
  },
  {
    word: "gazuza",
    meaning: "Hambre; coloquial.",
    example: "Llegué con una gazuza que me comería el frigorífico.",
  },
  {
    word: "pusilánime",
    meaning: "Sin ánimo ni valor para decidirse o afrontar algo difícil.",
    example: "Fue tan pusilánime que no se atrevió a pedir la cuenta.",
  },
  {
    word: "cuchufleta",
    meaning: "Broma o chanza.",
    example: "El público se reía con las cuchufletas del payaso.",
  },
  {
    word: "bicoca",
    meaning: "Cosa valiosa que se consigue a muy bajo precio o sin esfuerzo.",
    example: "El piso era una bicoca: barato y soleado.",
  },
  {
    word: "pirrarse",
    meaning: "Gustar o encantar mucho.",
    example: "Me pirran las torrijas.",
  },
  {
    word: "bodrio",
    meaning: "Cosa mal hecha o de mal gusto; también, guiso mal aderezado.",
    example: "La película era un bodrio y la vi entera.",
  },
  {
    word: "alharaca",
    meaning: "Demostración exagerada de enfado, queja o admiración por poca cosa.",
    example: "Montó una alharaca por un simple rasguño.",
  },
  {
    word: "pamema",
    meaning: "Cosa de poca importancia a la que se pretende dar mucha.",
    example: "Déjate de pamemas y ven a comer.",
  },
  {
    word: "relamido",
    meaning: "Afectado y demasiado pulcro.",
    example: "Tiene un hablar tan relamido que cuesta creerlo.",
  },
  {
    word: "zambomba",
    meaning: "Instrumento popular de Navidad: un cilindro tapado con una piel que suena al frotar una varilla.",
    example: "Los villancicos con zambomba animan cualquier cena.",
  },
  {
    word: "almirez",
    meaning: "Mortero pequeño de metal para machacar ajos y especias.",
    example: "Machacó el ajo en el almirez para el majado.",
  },
  {
    word: "mandanga",
    meaning: "Pachorra o flema; en plural, tonterías.",
    example: "Déjate de mandangas y dime la verdad.",
  },
  {
    word: "lambiscón",
    meaning: "Adulador; palabra usada en México y Centroamérica.",
    example: "El lambiscón de la oficina le aplaudía hasta los bostezos al jefe.",
  },
  {
    word: "barbilindo",
    meaning: "Hombre joven muy pagado de su buen aspecto.",
    example: "Llegó el barbilindo con el peinado impecable y no se miró a nadie más.",
  },
  {
    word: "arrapiezo",
    meaning: "Niño o muchacho de poca importancia; se dice con desprecio o con humor.",
    example: "Unos arrapiezos nos tocaron el timbre y salieron corriendo.",
  },
  {
    word: "trapío",
    meaning: "Garbo y buena planta, que se dice especialmente de una mujer; también, del toro de lidia.",
    example: "Caminaba con tanto trapío que todos se giraban.",
  },
  {
    word: "recoveco",
    meaning: "Vuelta o rincón escondido de un pasillo o un camino.",
    example: "Conocía todos los recovecos de la casa para jugar al escondite.",
  },
  {
    word: "sinecura",
    meaning: "Empleo bien pagado que da poco o nada de trabajo.",
    example: "Le dieron un cargo que era una sinecura.",
  },
  {
    word: "soflama",
    meaning: "Discurso o perorata, a veces encendida y pesada.",
    example: "Nos soltó una soflama de diez minutos sobre el reciclaje.",
  },
  {
    word: "trampantojo",
    meaning: "Trampa o ilusión con la que se hace ver lo que no es.",
    example: "La puerta del fondo era un trampantojo pintado en la pared.",
  },
  {
    word: "pintiparado",
    meaning: "Que viene a la medida de algo; muy adecuado.",
    example: "Esta bufanda me viene pintiparada para la nevada.",
  },
  {
    word: "tarambana",
    meaning: "Persona alocada y de poco juicio.",
    example: "De joven era un tarambana y solo pensaba en la juerga.",
  },
  {
    word: "sandio",
    meaning: "Necio y simple.",
    example: "Siempre hay algún sandio que se empeña en llevar la contraria.",
  },
  {
    word: "filfa",
    meaning: "Mentira o noticia falsa.",
    example: "Lo de que ha dado la vuelta al mundo es pura filfa.",
  },
  {
    word: "chamusquina",
    meaning: "Riña; también, olor a quemado. «Oler a chamusquina» es parecer que algo acabará en pelea.",
    example: "Aquella discusión empezó a oler a chamusquina.",
  },
  {
    word: "baturro",
    meaning: "Aragonés rústico; por extensión, propio de las tierras del Ebro.",
    example: "Cantaron una jota baturra con cachirulo y todo.",
  },
  {
    word: "tiquismiquis",
    meaning: "Reparos de poquísima importancia; también, quien los pone.",
    example: "Con tantos tiquismiquis tardamos una hora en elegir restaurante.",
  },
  {
    word: "orondo",
    meaning: "Muy satisfecho de sí mismo, lleno de presunción.",
    example: "Pasó orondo con su medalla recién estrenada.",
  },
  {
    word: "sicalíptico",
    meaning: "Que alude con malicia a lo picante; se aplica a un chiste, un cuadro o una revista.",
    example: "La revista era algo sicalíptica para su época.",
  },
  {
    word: "embeleco",
    meaning: "Embuste o engaño.",
    example: "No te dejes engañar por sus embelecos.",
  },
  {
    word: "calaverada",
    meaning: "Acción alocada propia de un calavera.",
    example: "Aquel viaje a la costa fue una calaverada.",
  },
  {
    word: "cochambre",
    meaning: "Suciedad grasienta y de mal olor.",
    example: "Limpia un poco, que no sé cómo vives entre tanta cochambre.",
  },
  {
    word: "anacoluto",
    meaning: "Inconsecuencia en la construcción de una frase.",
    example: "«Yo me parece que voy» es un anacoluto.",
  },
  {
    word: "camastrón",
    meaning: "Persona disimulada y astuta que espera su momento para actuar a su conveniencia.",
    example: "El camastrón esperó a que se fuera el jefe para pedir la tarde libre.",
  },
  {
    word: "zaragata",
    meaning: "Alboroto o gresca de gente que riñe o discute.",
    example: "Se armó una zaragata a la salida del partido.",
  },
  {
    word: "cenutrio",
    meaning: "Torpe o estúpido; coloquial.",
    example: "¡No seas cenutrio: aquí no cabe el sofá!",
  },
  {
    word: "antediluviano",
    meaning: "Anterior al diluvio universal; en el uso corriente, muy antiguo.",
    example: "El portátil era antediluviano y tardaba diez minutos en arrancar.",
  },
  {
    word: "morriña",
    meaning: "Tristeza o nostalgia, sobre todo de la tierra natal.",
    example: "Desde que se fue, le entra morriña cada vez que huele a mar.",
  },
  {
    word: "calamocano",
    meaning: "Ligeramente bebido, con la alegría justa.",
    example: "Tras dos copas de cava ya iba calamocano.",
  },
  {
    word: "pelmazo",
    meaning: "Persona persistentemente molesta y pesada.",
    example: "Ha vuelto el pelmazo que nos quiere vender una enciclopedia.",
  },
  {
    word: "topetazo",
    meaning: "Golpe dado con la cabeza.",
    example: "Me di un topetazo con la puerta del armario.",
  },
  {
    word: "zangolotear",
    meaning: "Moverse de un lado a otro sin concierto ni propósito.",
    example: "Se pasó la tarde zangoloteando por el pasillo.",
  },
  {
    word: "pijotero",
    meaning: "Que pone pegas a todo y resulta molesto.",
    example: "Es muy pijotero con la comida: todo lleva algún pero.",
  },
  {
    word: "cojitranco",
    meaning: "Que cojea de forma llamativa, dando pasos largos; despectivo.",
    example: "Cruzó la plaza hecho un cojitranco con la pierna escayolada.",
  },
  {
    word: "gaznápiro",
    meaning: "Palurdo simplón que se queda embobado con cualquier cosa.",
    example: "Me quedé como un gaznápiro mirando el truco.",
  },
  {
    word: "soponcio",
    meaning: "Desmayo o congoja; se usa casi siempre en broma.",
    example: "Casi le da un soponcio al ver la factura.",
  },
  {
    word: "zumbón",
    meaning: "Burlón y de genio festivo.",
    example: "Es muy zumbón, pero nunca con mala intención.",
  },
  {
    word: "zopenco",
    meaning: "Tonto y bruto.",
    example: "¡Zopenco, que has pisado el pastel!",
  },
  {
    word: "cogorza",
    meaning: "Borrachera; coloquial.",
    example: "¡Menuda cogorza se agarró en la verbena!",
  },
  {
    word: "remilgo",
    meaning: "Delicadeza exagerada y afectada, mostrada con gestos; se usa en plural.",
    example: "Comió sin remilgos, hasta rebañar el plato.",
  },
  {
    word: "aguachirle",
    meaning: "Líquido sin fuerza ni sustancia, como un caldo o un vino aguados.",
    example: "Esta sopa no es más que aguachirle.",
  },
  {
    word: "ñoño",
    meaning: "Apocado y de corto ingenio; también, soso o empalagoso.",
    example: "La película era tan ñoña que no pude terminarla.",
  },
  {
    word: "aguzanieves",
    meaning: "Pájaro pequeño que mueve la cola sin parar.",
    example: "Vimos una aguzanieves saltando por el sendero.",
  },
  {
    word: "grima",
    meaning: "Sensación desagradable, como la dentera, que producen ciertos ruidos o contactos.",
    example: "Me da grima el chirrido de la tiza en la pizarra.",
  },
  {
    word: "sablear",
    meaning: "Sacar dinero a alguien con peticiones hábiles o insistentes y sin pensar devolverlo.",
    example: "Cada vez que me ve intenta sablearme un café.",
  },
  {
    word: "cerbatana",
    meaning: "Tubo por el que se sopla para lanzar flechas o bolitas.",
    example: "De niños jugábamos con una cerbatana de papel.",
  },
  {
    word: "fetén",
    meaning: "Muy bueno o auténtico; coloquial.",
    example: "Hicimos un almuerzo fetén.",
  },
  {
    word: "alcuza",
    meaning: "Vasija en la que se guarda el aceite.",
    example: "Rellenó la alcuza antes de aliñar la ensalada.",
  },
  {
    word: "zarrapastroso",
    meaning: "Desaseado, andrajoso, con la ropa rota o sucia.",
    example: "Iba tan zarrapastroso que no lo dejaron pasar.",
  },
  {
    word: "mohín",
    meaning: "Mueca o gesto, normalmente de disgusto.",
    example: "Hizo un mohín y se cruzó de brazos.",
  },
  {
    word: "pelafustán",
    meaning: "Persona insignificante o mediocre, sin posición.",
    example: "Lo despidieron por pelafustán.",
  },
  {
    word: "cucaña",
    meaning: "Palo untado de grasa por el que hay que trepar para coger un premio; juego típico de feria.",
    example: "En las fiestas nadie consiguió llegar arriba de la cucaña.",
  },
  {
    word: "ignaro",
    meaning: "Que ignora todo sobre algo; sin noticia de las cosas.",
    example: "En mecánica soy un ignaro total.",
  },
  {
    word: "pizpireta",
    meaning: "Alegre, vivaz y algo coqueta.",
    example: "Una niña pizpireta contestaba a todo.",
  },
  {
    word: "escuchimizado",
    meaning: "Muy flaco y débil.",
    example: "Las plantas están escuchimizadas por falta de luz.",
  },
  {
    word: "ergástula",
    meaning: "En la antigua Roma, cárcel o prisión para esclavos.",
    example: "Los esclavos rebeldes acababan en la ergástula.",
  },
  {
    word: "peripuesto",
    meaning: "Arreglado con demasiado esmero y afectación.",
    example: "Llegó muy peripuesto, con gomina y pañuelo.",
  },
  {
    word: "paparrucha",
    meaning: "Tontería o cosa insustancial.",
    example: "Todo eso son paparruchas.",
  },
  {
    word: "buscapiés",
    meaning: "Cohete sin varilla que corre por el suelo entre los pies de la gente.",
    example: "Un buscapiés casi me quema las zapatillas.",
  },
  {
    word: "antojadizo",
    meaning: "Que tiene antojos con frecuencia.",
    example: "Con el embarazo se volvió muy antojadiza.",
  },
  {
    word: "badulaque",
    meaning: "Persona necia y sin consistencia.",
    example: "No le hagas caso a ese badulaque.",
  },
  {
    word: "tocomocho",
    meaning: "Timo con un billete de lotería falso presentado como premiado.",
    example: "Casi caigo en el tocomocho de un señor muy amable.",
  },
  {
    word: "aspaviento",
    meaning: "Demostración exagerada de un sentimiento; se usa en plural.",
    example: "Deja de hacer aspavientos: solo es un ratón.",
  },
  {
    word: "zalagarda",
    meaning: "Astucia maliciosa con la que se engaña a alguien fingiendo cortesía; también, emboscada.",
    example: "Cayó en la zalagarda de un vendedor muy amable.",
  },
  {
    word: "zascandil",
    meaning: "Persona inquieta y entrometida, de poca formalidad.",
    example: "Es un zascandil que no deja de meterse en líos.",
  },
  {
    word: "ojiplático",
    meaning: "Con los ojos como platos, muy asombrado.",
    example: "Me quedé ojiplático cuando me dijo el precio.",
  },
  {
    word: "chacota",
    meaning: "Broma o burla.",
    example: "Se lo tomaron a chacota y no hicieron caso.",
  },
  {
    word: "zangolotino",
    meaning: "Joven que se comporta como un niño.",
    example: "Con treinta años, sigue hecho un zangolotino.",
  },
  {
    word: "gallofa",
    meaning: "Holgazán y vagabundo que anda pidiendo limosna.",
    example: "Cada invierno aparecía el mismo gallofa a la puerta de la iglesia.",
  },
  {
    word: "ropavejero",
    meaning: "Persona que vende ropa vieja y otras cosas usadas.",
    example: "El ropavejero del rastro tenía un baúl lleno de chaquetas.",
  },
  {
    word: "alifafe",
    meaning: "Achaque leve, sobre todo de la vejez; se usa en plural.",
    example: "Me cuenta sus alifafes de lunes a domingo.",
  },
  {
    word: "bambolla",
    meaning: "Fausto o ostentación con más apariencia que realidad.",
    example: "Todo era bambolla: la mansión estaba alquilada.",
  },
  {
    word: "sacamuelas",
    meaning: "Dentista, dicho con humor; antiguamente, quien sacaba muelas.",
    example: "Ni loco vuelvo a dejar que me toque ese sacamuelas.",
  },
  {
    word: "estrafalario",
    meaning: "Extravagante en su forma de pensar o de actuar.",
    example: "Siempre lleva sombreros estrafalarios.",
  },
  {
    word: "tropelía",
    meaning: "Atropello o abuso cometido por quien tiene poder.",
    example: "Denunciaron las tropelías del casero.",
  },
  {
    word: "escarpia",
    meaning: "Clavo con la cabeza doblada para colgar cosas.",
    example: "Colgó el cuadro de una escarpia que encontró en el cajón.",
  },
  {
    word: "mangante",
    meaning: "Que roba o se aprovecha de los demás; coloquial.",
    example: "Vigila la cartera, que esto está lleno de mangantes.",
  },
  {
    word: "melindre",
    meaning: "Delicadeza afectada y excesiva en el modo de hablar o actuar.",
    example: "Déjate de melindres y acepta el regalo.",
  },
  {
    word: "boquirrubio",
    meaning: "Que cuenta todo lo que sabe sin guardar reserva; también, ingenuo.",
    example: "Con un boquirrubio cerca no hay sorpresa que dure.",
  },
  {
    word: "zoquete",
    meaning: "Persona torpe y lenta para entender.",
    example: "No seas zoquete: te lo he explicado tres veces.",
  },
  {
    word: "arrellanarse",
    meaning: "Ponerse cómodo y a gusto en un asiento, repantigándose.",
    example: "Se arrellanó en el sillón con la manta y el mando.",
  },
  {
    word: "fanfarria",
    meaning: "Conjunto musical ruidoso, sobre todo de instrumentos de metal.",
    example: "Una fanfarria recibió al ciclista.",
  },
  {
    word: "pitorreo",
    meaning: "Burla o broma a costa de alguien.",
    example: "Se lo tomó a pitorreo y no hizo caso.",
  },
  {
    word: "jeribeque",
    meaning: "Gesto o mueca con contorsión; se usa en plural.",
    example: "Hacía jeribeques para que el bebé se riera.",
  },
  {
    word: "chirimbolo",
    meaning: "Objeto de forma extraña cuyo nombre no se sabe o no se recuerda.",
    example: "Pásame ese chirimbolo de la caja de herramientas.",
  },
  {
    word: "guirigay",
    meaning: "Gritería y confusión cuando varios hablan a la vez.",
    example: "Con tanto guirigay no se oía ni el timbre.",
  },
  {
    word: "zalamero",
    meaning: "Que hace zalamerías: halagos y mimos para conseguir algo.",
    example: "Cuando se pone zalamero es que va a pedirme algo.",
  },
  {
    word: "adefesio",
    meaning: "Persona o cosa ridícula, extravagante o muy fea.",
    example: "Aquel jarrón era un adefesio, pero era regalo.",
  },
  {
    word: "galimatías",
    meaning: "Lenguaje o texto tan enrevesado que no se entiende.",
    example: "El manual era un galimatías.",
  },
  {
    word: "esperpento",
    meaning: "Persona, cosa o situación grotesca y deforme a la vez que cómica.",
    example: "Con aquel disfraz de pulpo parecía un esperpento.",
  },
  {
    word: "berenjenal",
    meaning: "Lío o embrollo en el que uno se mete.",
    example: "Por decir que sí a todo me metí en un berenjenal.",
  },
  {
    word: "gazmoño",
    meaning: "Que aparenta una devoción o unos escrúpulos que no tiene.",
    example: "Con ese aire gazmoño no engaña a nadie.",
  },
  {
    word: "entreverar",
    meaning: "Mezclar cosas distintas unas con otras.",
    example: "Entreveró chistes con datos serios y nadie se aburrió.",
  },
  {
    word: "cascabelero",
    meaning: "Alegre y poco serio, de poco seso.",
    example: "Con su aire cascabelero, la reunión parecía una fiesta.",
  },
  {
    word: "rocambolesco",
    meaning: "Extraordinario, exagerado o inverosímil, como en una novela de aventuras.",
    example: "Nos contó una historia rocambolesca sobre una maleta perdida.",
  },
  {
    word: "merluzo",
    meaning: "Hombre bobo y tonto; dicho en broma.",
    example: "¿Qué haces ahí, con cara de merluzo?",
  },
  {
    word: "mojama",
    meaning: "Cecina de atún, un manjar de aperitivo.",
    example: "Con una cerveza y un platito de mojama, la tarde es otra.",
  },
  {
    word: "furibundo",
    meaning: "Colérico, a punto de estallar de rabia.",
    example: "Salió furibundo de la reunión.",
  },
  {
    word: "cuchitril",
    meaning: "Habitación pequeña y poco limpia.",
    example: "Vivía en un cuchitril, pero con vistas.",
  },
  {
    word: "tabarra",
    meaning: "Molestia causada por algo pesado e insistente; «dar la tabarra».",
    example: "Me dio la tabarra todo el viaje con el mismo tema.",
  },
  {
    word: "remanguillé",
    meaning: "En la expresión «a la remanguillé»: de forma desordenada.",
    example: "Dejó la habitación a la remanguillé.",
  },
  {
    word: "potingue",
    meaning: "Mejunje de aspecto o sabor desagradable.",
    example: "No había quien tragara aquel potingue de hierbas.",
  },
  {
    word: "zurriburri",
    meaning: "Barullo y confusión.",
    example: "En la estación había un zurriburri de maletas y gritos.",
  },
  {
    word: "dengue",
    meaning: "Melindre: delicadeza exagerada de palabras o gestos; se usa en plural.",
    example: "Déjate de dengues y termina de comer.",
  },
  {
    word: "dislate",
    meaning: "Disparate: algo dicho o hecho sin sentido.",
    example: "Firmar sin leer fue un dislate.",
  },
  {
    word: "enjundia",
    meaning: "Parte más sustanciosa e importante de algo no material.",
    example: "Fue un discurso breve pero con enjundia.",
  },
  {
    word: "ataraxia",
    meaning: "Calma total del ánimo, sin que nada te altere.",
    example: "Con el móvil apagado alcanzó la ataraxia.",
  },
  {
    word: "abrojo",
    meaning: "Planta espinosa cuyos frutos se enganchan en la ropa.",
    example: "Volví con los pantalones llenos de abrojos.",
  },
  {
    word: "estulticia",
    meaning: "Necedad; tontería grande.",
    example: "Fue una estulticia creerse el primer bulo que le llegó.",
  },
  {
    word: "vejestorio",
    meaning: "Persona muy vieja; se dice con desprecio o con humor.",
    example: "Dicen que el abuelo es un vejestorio, pero baila mejor que nadie.",
  },
  {
    word: "galbana",
    meaning: "Pereza o desgana de hacer algo.",
    example: "Después de la comida de Navidad nos entró una galbana enorme.",
  },
  {
    word: "escabechina",
    meaning: "Destrozo o estrago grande.",
    example: "El gato hizo una escabechina en el árbol de Navidad.",
  },
  {
    word: "bullanguero",
    meaning: "Alborotador y amigo de bullas.",
    example: "Una pandilla bullanguera llenó el parque.",
  },
  {
    word: "apoquinar",
    meaning: "Pagar a regañadientes lo que a uno le toca de un gasto.",
    example: "Nos tocó apoquinar veinte euros por cabeza para el regalo.",
  },
  {
    word: "sibarita",
    meaning: "Persona que se trata con mucho regalo y refinamiento.",
    example: "Como buen sibarita, solo come el pan recién hecho.",
  },
  {
    word: "morrocotudo",
    meaning: "Muy grande o extraordinario.",
    example: "Pesqué un resfriado morrocotudo.",
  },
  {
    word: "bandarra",
    meaning: "Sinvergüenza; coloquial.",
    example: "Los bandarras con los que anda siempre se meten en líos.",
  },
  {
    word: "rimbombante",
    meaning: "Ostentoso y llamativo; también, que rimbomba, con mucho ruido.",
    example: "Eligió un nombre rimbombante para una tienda diminuta.",
  },
  {
    word: "orate",
    meaning: "Persona que ha perdido el juicio; palabra culta.",
    example: "El pobre orate hablaba solo en la plaza.",
  },
  {
    word: "dornajo",
    meaning: "Artesa pequeña que sirve para dar de comer a los cerdos o para fregar.",
    example: "Llenó el dornajo de agua para los patos.",
  },
  {
    word: "rezongar",
    meaning: "Gruñir o refunfuñar al obedecer algo de mala gana.",
    example: "Se fue rezongando porque le tocaba fregar.",
  },
  {
    word: "tejemaneje",
    meaning: "Mucha actividad o movimiento al hacer algo; también, enredos.",
    example: "Menudo tejemaneje se trae con las cuentas.",
  },
  {
    word: "gollería",
    meaning: "Manjar exquisito y delicado.",
    example: "Para él, un bocadillo de jamón era una gollería.",
  },
  {
    word: "arrebol",
    meaning: "Color rojizo de las nubes iluminadas por el sol; también, el del rostro.",
    example: "El cielo se llenó de arrebol justo antes de irse el sol.",
  },
  {
    word: "ajumarse",
    meaning: "Emborracharse; coloquial.",
    example: "Con dos chupitos ya se ajumó.",
  },
  {
    word: "arcano",
    meaning: "Secreto, oculto, que cuesta de conocer.",
    example: "El mago le enseñó arcanos que nunca contó.",
  },
  {
    word: "zarabanda",
    meaning: "Danza lenta y solemne del siglo XVII; también, danza popular antigua.",
    example: "En el concierto sonó una zarabanda de Bach.",
  },
  {
    word: "triquiñuela",
    meaning: "Truco o rodeo con el que alguien busca salirse con la suya.",
    example: "Usó todo tipo de triquiñuelas para colarse en la fila.",
  },
  {
    word: "aliquebrado",
    meaning: "Alicaído, de ánimo decaído.",
    example: "Después de la derrota andaba aliquebrado.",
  },
  {
    word: "cafre",
    meaning: "Bárbaro y cruel; también, grosero y bruto en la conducta.",
    example: "Qué cafre, nos cerró el paso sin mirar.",
  },
  {
    word: "bisbisear",
    meaning: "Hablar en voz baja, susurrando.",
    example: "Bisbiseaban durante la película y nadie los oía.",
  },
  {
    word: "patidifuso",
    meaning: "Parado de asombro, sin saber qué decir.",
    example: "Se quedó patidifuso al ver quién llamaba a la puerta.",
  },
  {
    word: "rifirrafe",
    meaning: "Riña ligera y sin importancia.",
    example: "Hubo un rifirrafe en la cola, pero nadie salió herido.",
  },
  {
    word: "pasmarote",
    meaning: "Persona embobada o parada por una pequeña cosa.",
    example: "No te quedes de pasmarote y ven a ayudarme.",
  },
  {
    word: "fisgonear",
    meaning: "Husmear en lo que no te importa, por costumbre.",
    example: "Lo pillaron fisgoneando en el cajón de los regalos.",
  },
  {
    word: "vericueto",
    meaning: "Lugar de paso difícil; también, parte enrevesada de un asunto.",
    example: "Se perdió en los vericuetos de la burocracia.",
  },
  {
    word: "chascarrillo",
    meaning: "Anécdota ligera y graciosa; frase de doble sentido.",
    example: "El abuelo contaba chascarrillos después de comer.",
  },
  {
    word: "zascandilear",
    meaning: "Andar de un lado a otro sin hacer nada de provecho.",
    example: "Se pasa el día zascandileando por la oficina.",
  },
  {
    word: "zaguán",
    meaning: "Espacio cubierto a la entrada de una casa, junto a la puerta de la calle.",
    example: "Dejaron las bicicletas en el zaguán.",
  },
  {
    word: "ñiquiñaque",
    meaning: "Persona o cosa muy despreciable; se usa poco.",
    example: "No le des importancia a ese ñiquiñaque.",
  },
  {
    word: "gárrulo",
    meaning: "Muy hablador; se dice también de un pájaro que canta mucho.",
    example: "Un vecino gárrulo nos entretuvo media hora en el ascensor.",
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
