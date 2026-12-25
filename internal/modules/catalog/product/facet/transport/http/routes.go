package facethttp

import "github.com/gin-gonic/gin"

// RegisterPublicRoutes 注册公开筛选维度端点。
func RegisterPublicRoutes(public gin.IRoutes, handler *PublicHandler) {
	if public == nil || handler == nil {
		panic("catalog facet public routes: required dependency is nil")
	}
	public.GET("/facets", handler.List)
}

// RegisterAdminRoutes 注册后台筛选维度与取值端点。
func RegisterAdminRoutes(admin gin.IRoutes, handler *AdminFacetHandler) {
	if admin == nil || handler == nil {
		panic("catalog facet admin routes: required dependency is nil")
	}
	admin.GET("/facets", handler.GetAdminFacets)
	admin.POST("/facets", handler.CreateFacet)
	admin.PUT("/facets/:id", handler.UpdateFacet)
	admin.PATCH("/facets/:id/active", handler.PatchFacetActive)
	admin.DELETE("/facets/:id", handler.DeleteFacet)
	admin.GET("/facets/:id/values", handler.GetFacetValues)
	admin.POST("/facet-values", handler.CreateFacetValue)
	admin.PUT("/facet-values/:id", handler.UpdateFacetValue)
	admin.PATCH("/facet-values/:id/active", handler.PatchFacetValueActive)
	admin.DELETE("/facet-values/:id", handler.DeleteFacetValue)
}
