//go:build !azure_sdk

package voicebench

import "context"

// NewSDKOpener is unavailable without the azure_sdk tag.
func NewSDKOpener(key, region string, segmentationMs int) Opener {
	return func(context.Context) (StreamSession, error) { return nil, ErrNotBuilt }
}
