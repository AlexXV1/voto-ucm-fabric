'use strict';

// Punto de entrada del chaincode: Fabric solo expone las clases listadas en
// "contracts". El primer contrato es el contrato por defecto, por lo que sus
// funciones se invocan sin prefijo (p. ej. "EmitirVoto").
const VotacionContract = require('./lib/votacionContract');

module.exports.VotacionContract = VotacionContract;
module.exports.contracts = [VotacionContract];
