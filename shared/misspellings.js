/** @param {string} text @returns {Record<string, string>} */
const pairs = (text) =>
  Object.fromEntries(
    text
      .split(/\s+/)
      .filter(Boolean)
      .map((pair) => pair.split(":"))
  );

/** @type {Readonly<Record<string, Record<string, string>>>} */
export const MISSPELLINGS_BY_LANGUAGE = Object.freeze({
  de: pairs(`seperat:separat seperate:separate standart:standard wiederspiegeln:widerspiegeln wiederspiegelt:widerspiegelt
    addresse:adresse rythmus:rhythmus rhytmus:rhythmus maschiene:maschine reperatur:reparatur vorraus:voraus
    nähmlich:nämlich warscheinlich:wahrscheinlich entgültig:endgültig ziehmlich:ziemlich tollerant:tolerant
    agressiv:aggressiv interressant:interessant dilletant:dilettant vieleicht:vielleicht terasse:terrasse
    akkustik:akustik lilla:lila ersteinmal:erst einmal garnicht:gar nicht imgrunde:im grunde
    aufjedenfall:auf jeden fall stehts:stets poralisieren:polarisieren`),
  es: pairs(`nesecario:necesario nececario:necesario expontáneo:espontáneo haiga:haya hayga:haya preveer:prever
    aereopuerto:aeropuerto aereopuertos:aeropuertos dijistes:dijiste hicistes:hiciste fuistes:fuiste
    metereología:meteorología inflacción:inflación extrangero:extranjero desición:decisión travez:través
    atravez:a través sinembargo:sin embargo osea:o sea porfavor:por favor hechar:echar asin:así
    contruir:construir contrucción:construcción incluído:incluido cocreta:croqueta`),
  fr: pairs(`dévellopement:développement developpement:développement dévelloper:développer developper:développer
    apeller:appeler aggrandir:agrandir parmis:parmi malgrés:malgré dilemne:dilemme aréoport:aéroport
    rénumération:rémunération courrir:courir néammoins:néanmoins apparement:apparemment notament:notamment
    addresse:adresse comission:commission professionel:professionnel professionelle:professionnelle
    traditionel:traditionnel personellement:personnellement fonctionalité:fonctionnalité fonctionalités:fonctionnalités
    occurence:occurrence interressant:intéressant`),
  it: pairs(`propio:proprio efficenza:efficienza sufficente:sufficiente efficente:efficiente accellerare:accelerare
    daccordo:d'accordo perchè:perché poichè:poiché affinchè:affinché benchè:benché sopratutto:soprattutto
    coscenza:coscienza scenza:scienza deficenza:deficienza beneficienza:beneficenza aereoporto:aeroporto
    metereologia:meteorologia ingeniere:ingegnere pultroppo:purtroppo
    propietà:proprietà propietario:proprietario`),
  nl: pairs(`eigelijk:eigenlijk onmiddelijk:onmiddellijk interresant:interessant parralel:parallel financiëel:financieel
    defenitief:definitief aplicatie:applicatie adress:adres addres:adres accomodatie:accommodatie bijvoorbeel:bijvoorbeeld
    mischien:misschien geintereseerd:geïnteresseerd intresse:interesse catagorie:categorie onstaan:ontstaan`),
  pt: pairs(`excessão:exceção previlégio:privilégio beneficiente:beneficente mendingo:mendigo asterístico:asterisco
    impecílio:empecilho concerteza:com certeza derepente:de repente menas:menos opnião:opinião cidadões:cidadãos
    advinhar:adivinhar iorgute:iogurte poblema:problema ezemplo:exemplo seje:seja esteje:esteja mortandela:mortadela
    excessões:exceções`)
});
