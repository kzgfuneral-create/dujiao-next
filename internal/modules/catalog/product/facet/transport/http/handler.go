package facethttp

import (
	"errors"

	facetapp "github.com/dujiao-next/internal/modules/catalog/product/facet/application"
	facetcontract "github.com/dujiao-next/internal/modules/catalog/product/facet/contract"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	facetpresenter "github.com/dujiao-next/internal/modules/catalog/product/facet/transport/presenter"
	"github.com/dujiao-next/internal/platform/http/ginutil"
	"github.com/dujiao-next/internal/platform/http/response"

	"github.com/gin-gonic/gin"
)

// PublicFacetQueries 是公开筛选维度接口所需的最小用例接口。
type PublicFacetQueries interface {
	ListActiveFacets() ([]facetapp.FacetSummary, error)
}

// AdminFacetService 是后台筛选维度与取值管理所需的最小用例接口。
type AdminFacetService interface {
	ListFacets(includeInactive bool) ([]facetapp.FacetSummary, error)
	ListValues(facetID uint, includeInactive bool) ([]facetapp.FacetValueSummary, error)
	CreateFacet(input facetapp.FacetInput) (*facetdomain.Facet, error)
	UpdateFacet(id uint, input facetapp.FacetInput) (*facetdomain.Facet, error)
	SetFacetActive(id uint, active bool) (*facetdomain.Facet, error)
	DeleteFacet(id uint) error
	CreateFacetValue(input facetapp.FacetValueInput) (*facetdomain.FacetValue, error)
	UpdateFacetValue(id uint, input facetapp.FacetValueInput) (*facetdomain.FacetValue, error)
	SetFacetValueActive(id uint, active bool) (*facetdomain.FacetValue, error)
	DeleteFacetValue(id uint) error
}

// PublicHandler 处理公开筛选维度请求。
type PublicHandler struct {
	queries PublicFacetQueries
}

// NewPublicHandler 创建公开筛选维度 Handler。
func NewPublicHandler(queries PublicFacetQueries) *PublicHandler {
	if queries == nil {
		panic("catalog facet public handler: queries are nil")
	}
	return &PublicHandler{queries: queries}
}

// List 返回启用中的筛选维度及其取值（含商品计数）。
func (h *PublicHandler) List(c *gin.Context) {
	summaries, err := h.queries.ListActiveFacets()
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.facet_fetch_failed", err)
		return
	}
	response.Success(c, facetpresenter.ListFacets(summaries))
}

// AdminFacetHandler 处理后台筛选维度与取值管理请求。
type AdminFacetHandler struct {
	service AdminFacetService
}

// NewAdminHandler 创建后台筛选维度 Handler。
func NewAdminHandler(service AdminFacetService) *AdminFacetHandler {
	if service == nil {
		panic("catalog facet admin handler: service is nil")
	}
	return &AdminFacetHandler{service: service}
}

// FacetRequest 是创建与更新筛选维度的请求体。
type FacetRequest struct {
	Slug      string                 `json:"slug" binding:"required"`
	Name      map[string]interface{} `json:"name" binding:"required"`
	Icon      string                 `json:"icon"`
	SortOrder int                    `json:"sort_order"`
	IsActive  *bool                  `json:"is_active"`
}

// FacetValueRequest 是创建与更新筛选取值的请求体。
type FacetValueRequest struct {
	FacetID   uint                   `json:"facet_id"`
	Slug      string                 `json:"slug" binding:"required"`
	Name      map[string]interface{} `json:"name" binding:"required"`
	SortOrder int                    `json:"sort_order"`
	IsActive  *bool                  `json:"is_active"`
}

// GetAdminFacets 获取维度列表（含停用）。
func (h *AdminFacetHandler) GetAdminFacets(c *gin.Context) {
	summaries, err := h.service.ListFacets(true)
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.facet_fetch_failed", err)
		return
	}
	response.Success(c, facetpresenter.ListAdminFacets(summaries))
}

// CreateFacet 创建筛选维度。
func (h *AdminFacetHandler) CreateFacet(c *gin.Context) {
	var req FacetRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}
	facet, err := h.service.CreateFacet(facetapp.FacetInput{
		Slug:      req.Slug,
		NameJSON:  req.Name,
		Icon:      req.Icon,
		SortOrder: req.SortOrder,
		IsActive:  req.IsActive,
	})
	if err != nil {
		respondFacetError(c, err, "error.facet_create_failed")
		return
	}
	response.Success(c, facetpresenter.AdminFacetOf(facet))
}

// UpdateFacet 更新筛选维度。
func (h *AdminFacetHandler) UpdateFacet(c *gin.Context) {
	id, err := facetapp.ParseFacetID(c.Param("id"))
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	var req FacetRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}
	facet, err := h.service.UpdateFacet(id, facetapp.FacetInput{
		Slug:      req.Slug,
		NameJSON:  req.Name,
		Icon:      req.Icon,
		SortOrder: req.SortOrder,
		IsActive:  req.IsActive,
	})
	if err != nil {
		respondFacetError(c, err, "error.facet_update_failed")
		return
	}
	response.Success(c, facetpresenter.AdminFacetOf(facet))
}

// PatchFacetActiveRequest 切换维度启用状态请求。
type PatchFacetActiveRequest struct {
	IsActive bool `json:"is_active"`
}

// PatchFacetActive 切换维度启用状态。
func (h *AdminFacetHandler) PatchFacetActive(c *gin.Context) {
	id, err := facetapp.ParseFacetID(c.Param("id"))
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	var req PatchFacetActiveRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}
	facet, err := h.service.SetFacetActive(id, req.IsActive)
	if err != nil {
		respondFacetError(c, err, "error.facet_update_failed")
		return
	}
	response.Success(c, facetpresenter.AdminFacetOf(facet))
}

// DeleteFacet 软删筛选维度。
func (h *AdminFacetHandler) DeleteFacet(c *gin.Context) {
	id, err := facetapp.ParseFacetID(c.Param("id"))
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	if err := h.service.DeleteFacet(id); err != nil {
		respondFacetError(c, err, "error.facet_delete_failed")
		return
	}
	response.Success(c, nil)
}

// GetFacetValues 获取某维度下的取值列表。
func (h *AdminFacetHandler) GetFacetValues(c *gin.Context) {
	id, err := facetapp.ParseFacetID(c.Param("id"))
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	summaries, err := h.service.ListValues(id, true)
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.facet_fetch_failed", err)
		return
	}
	response.Success(c, facetpresenter.ListAdminValues(summaries))
}

// CreateFacetValue 创建筛选取值。
func (h *AdminFacetHandler) CreateFacetValue(c *gin.Context) {
	var req FacetValueRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}
	if req.FacetID == 0 {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	value, err := h.service.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:   req.FacetID,
		Slug:      req.Slug,
		NameJSON:  req.Name,
		SortOrder: req.SortOrder,
		IsActive:  req.IsActive,
	})
	if err != nil {
		respondFacetError(c, err, "error.facet_create_failed")
		return
	}
	response.Success(c, facetpresenter.AdminValueOf(value))
}

// UpdateFacetValue 更新筛选取值。
func (h *AdminFacetHandler) UpdateFacetValue(c *gin.Context) {
	id, err := facetapp.ParseFacetID(c.Param("id"))
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	var req FacetValueRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}
	value, err := h.service.UpdateFacetValue(id, facetapp.FacetValueInput{
		FacetID:   req.FacetID,
		Slug:      req.Slug,
		NameJSON:  req.Name,
		SortOrder: req.SortOrder,
		IsActive:  req.IsActive,
	})
	if err != nil {
		respondFacetError(c, err, "error.facet_update_failed")
		return
	}
	response.Success(c, facetpresenter.AdminValueOf(value))
}

// PatchFacetValueActiveRequest 切换取值启用状态请求。
type PatchFacetValueActiveRequest struct {
	IsActive bool `json:"is_active"`
}

// PatchFacetValueActive 切换取值启用状态。
func (h *AdminFacetHandler) PatchFacetValueActive(c *gin.Context) {
	id, err := facetapp.ParseFacetID(c.Param("id"))
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	var req PatchFacetValueActiveRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}
	value, err := h.service.SetFacetValueActive(id, req.IsActive)
	if err != nil {
		respondFacetError(c, err, "error.facet_update_failed")
		return
	}
	response.Success(c, facetpresenter.AdminValueOf(value))
}

// DeleteFacetValue 软删筛选取值。
func (h *AdminFacetHandler) DeleteFacetValue(c *gin.Context) {
	id, err := facetapp.ParseFacetID(c.Param("id"))
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
		return
	}
	if err := h.service.DeleteFacetValue(id); err != nil {
		respondFacetError(c, err, "error.facet_delete_failed")
		return
	}
	response.Success(c, nil)
}

// respondFacetError 把领域错误映射成契约 §3.6 的错误码。
func respondFacetError(c *gin.Context, err error, fallbackKey string) {
	switch {
	case errors.Is(err, facetcontract.ErrNotFound):
		ginutil.RespondError(c, response.CodeNotFound, "error.facet_not_found", nil)
	case errors.Is(err, facetcontract.ErrSlugExists):
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_slug_exists", nil)
	case errors.Is(err, facetcontract.ErrInUse):
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_in_use", nil)
	case errors.Is(err, facetcontract.ErrInvalid):
		ginutil.RespondError(c, response.CodeBadRequest, "error.facet_invalid", nil)
	default:
		ginutil.RespondError(c, response.CodeInternal, fallbackKey, err)
	}
}
