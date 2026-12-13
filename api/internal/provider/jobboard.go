package provider

import (
	"github.com/cog-forge/rolecue/api/internal/features/jobboard/repository"
	"github.com/cog-forge/rolecue/api/internal/features/jobboard/service"
	"github.com/cog-forge/rolecue/api/internal/handler"
	"github.com/cog-forge/rolecue/api/internal/pkg/cache"
	"github.com/cog-forge/rolecue/api/internal/pkg/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

func ProvideJobBoardRepository(pool *pgxpool.Pool) *repository.Repository {
	return repository.NewRepository(pool)
}
func ProvideJobBoardService(repo *repository.Repository, store storage.Store, c cache.Store) (*service.Service, error) {
	svc, err := service.New(repo, store)
	if err != nil {
		return nil, err
	}
	svc.SetCache(c)
	return svc, nil
}
func ProvideJobBoardHandler(svc *service.Service) *handler.JobBoardHandler {
	return handler.NewJobBoardHandler(svc)
}
