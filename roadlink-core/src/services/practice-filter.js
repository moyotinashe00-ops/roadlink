// Figures count one kind of incident at a time: real ones on a live server, practice ones in training mode, so a
// practice run never shows up in the live response times and a trainee still sees figures for the practice run.
// The value is a boolean constant chosen here, never user input, so it is safe to put straight into SQL.
const config = require('../config');

const sameKind = (alias) => `${alias ? `${alias}.` : ''}is_practice IS ${config.trainingMode ? 'TRUE' : 'FALSE'}`;

module.exports = { sameKind };
