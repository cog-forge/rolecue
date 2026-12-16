package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/cog-forge/rolecue/api/internal/pkg/logger"
	"github.com/cog-forge/rolecue/api/internal/provider"
)

// @title AI Interview Practice API
// @version 1.0.0
// @description Application API endpoints protected by Better Auth session cookies. Health is liveness only.
// @BasePath /
// @securityDefinitions.apikey SessionCookie
// @in header
// @name Cookie
// @description Better Auth HttpOnly session cookie. Production uses __Secure-rolecue.session_token; browser sends cookies automatically.
func main() {
	var configPath string
	flag.StringVar(&configPath, "config", "", "path to config file")
	flag.Parse()
	if err := run(configPath); err != nil {
		fmt.Fprintf(os.Stderr, "API stopped: %v\n", err)
		os.Exit(1)
	}
}

func run(configPath string) error {
	app, cleanup, err := InitializeApplication(configPath)
	if err != nil {
		return fmt.Errorf("initialize application: %w", err)
	}
	defer cleanup()

	app.Logger.Info("Starting AI Interview Practice API",
		logger.String("environment", app.Config.App.Environment),
		logger.String("version", app.Config.App.Version),
	)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	provider.StartApplicationExpiryRunner(ctx, app.Expiry)
	app.Jobs.Start(ctx)
	err = serve(ctx, app.Server, app.Config.Server.ShutdownTimeout)
	// http.Server.Shutdown does not track hijacked connections: close the live interview sockets with
	// 1001 and give their in-flight answers the same time to be stored.
	liveCtx, cancel := context.WithTimeout(context.Background(), app.Config.Server.ShutdownTimeout)
	defer cancel()
	if liveErr := app.LiveInterviews.Hub().Shutdown(liveCtx); liveErr != nil {
		app.Logger.Warn("Live interviews did not stop in time", logger.Error(liveErr))
	}
	// The signal context is already cancelled, so the jobs and expiry pass are stopping; wait for runs in flight.
	jobsCtx, cancelJobs := context.WithTimeout(context.Background(), app.Config.Server.ShutdownTimeout)
	defer cancelJobs()
	if jobsErr := app.Jobs.Stop(jobsCtx); jobsErr != nil {
		app.Logger.Warn("System jobs did not stop in time", logger.Error(jobsErr))
	}
	if expiryErr := app.Expiry.Stop(jobsCtx); expiryErr != nil {
		app.Logger.Warn("Application expiry runner did not stop in time", logger.Error(expiryErr))
	}
	return err
}

type httpServer interface {
	Start() error
	Shutdown(context.Context) error
	Close() error
}

func serve(ctx context.Context, server httpServer, timeout time.Duration) error {
	serverErrors := make(chan error, 1)

	go func() {
		serverErrors <- server.Start()
	}()

	select {
	case <-ctx.Done():
		// Normal shutdown path.
	case startErr := <-serverErrors:
		if errors.Is(startErr, http.ErrServerClosed) {
			return nil
		}
		return startErr
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	shutdownErr := server.Shutdown(shutdownCtx)
	if shutdownErr != nil {
		shutdownErr = errors.Join(shutdownErr, server.Close())
	}

	startErr := <-serverErrors
	if errors.Is(startErr, http.ErrServerClosed) {
		startErr = nil
	}

	return errors.Join(startErr, shutdownErr)
}
