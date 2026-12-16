// Replace fields owned by the shortcut, preserving the period/account/other rules.
// Existing OR expressions remain explicit and are not silently reinterpreted.
module.exports={compose:require('@axel/domain/src/filter-presets.mjs').composePreset};
