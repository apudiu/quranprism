package main

import "testing"

func TestFreshOnlyInDevelopment(t *testing.T) {
	for env, allowed := range map[string]bool{
		"development": true,
		"staging":     false,
		"production":  false,
		"":            false,
	} {
		if err := onlyInDevelopment(env); (err == nil) != allowed {
			t.Errorf("APP_ENV=%q: allowed = %v, want %v", env, err == nil, allowed)
		}
	}
}
