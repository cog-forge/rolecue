package provider

import (
	"context"
	"errors"

	"github.com/cog-forge/rolecue/api/internal/features/auth/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideAuthHandler(authService service.AuthService) *handler.AuthHandler {
	return handler.NewAuthHandler(authService)
}

func ProvideHealthHandler(pool *pgxpool.Pool) *handler.HealthHandler {
	if pool == nil {
		return handler.NewHealthHandler()
	}
	return handler.NewHealthHandlerWithReadiness(func(ctx context.Context) error {
		if err := pool.Ping(ctx); err != nil {
			return err
		}
		// Match auth /readyz: verify a single, non-dirty schema_migrations row.
		rows, err := pool.Query(ctx, "SELECT dirty FROM public.schema_migrations")
		if err != nil {
			return err
		}
		defer rows.Close()
		count := 0
		for rows.Next() {
			var dirty bool
			if err := rows.Scan(&dirty); err != nil {
				return err
			}
			if dirty {
				return errors.New("schema_migrations is dirty")
			}
			count++
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if count != 1 {
			return errors.New("schema_migrations missing applied version")
		}
		return nil
	})
}
