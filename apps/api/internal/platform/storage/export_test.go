package storage

// Damage makes the store expect other bytes than those that are sent, as after a fault on
// the way.
func (f *File) Damage() { f.md5 = "1B2M2Y8AsgTpgAmY7PhCfg==" }
