package application

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/dujiao-next/internal/modules/sitemap/contract"
)

type catalogStub struct {
	calls      int
	products   []contract.Product
	categories []contract.Category
}

func (c *catalogStub) ListActiveCategories() ([]contract.Category, error) {
	c.calls++
	return c.categories, nil
}

func (c *catalogStub) ListActiveProducts(int) ([]contract.Product, error) {
	c.calls++
	return c.products, nil
}

type postStub struct {
	calls int
}

func (p *postStub) ListPublishedPosts(context.Context, int) ([]contract.PublishedPost, error) {
	p.calls++
	return nil, nil
}

type cacheStub struct {
	value    string
	setKey   string
	setValue string
	setTTL   time.Duration
}

func (c *cacheStub) GetString(context.Context, string) (string, error) {
	return c.value, nil
}

func (c *cacheStub) SetString(_ context.Context, key, value string, ttl time.Duration) error {
	c.setKey = key
	c.setValue = value
	c.setTTL = ttl
	return nil
}

func TestGenerateReturnsCachedDocumentWithoutReadingSources(t *testing.T) {
	catalog := &catalogStub{}
	posts := &postStub{}
	cache := &cacheStub{value: "<cached/>"}
	service, err := NewService(catalog, posts, cache)
	if err != nil {
		t.Fatalf("new service failed: %v", err)
	}

	got, err := service.Generate(context.Background(), "https://example.com/")
	if err != nil {
		t.Fatalf("generate failed: %v", err)
	}
	if got != "<cached/>" {
		t.Fatalf("cached document got %q", got)
	}
	if catalog.calls != 0 || posts.calls != 0 {
		t.Fatalf("cache hit must skip sources: catalog=%d posts=%d", catalog.calls, posts.calls)
	}
}

func TestGenerateLLMsOmitsStaleClaimsAndUnsoldRegions(t *testing.T) {
	catalog := &catalogStub{
		products: []contract.Product{{
			Slug:        "cmhk-ai-sim",
			Title:       "香港 20GB · 365天",
			Description: "免实名；插卡即用",
		}},
		categories: []contract.Category{
			{Slug: "us-eu", Name: "欧洲"},
			{Slug: "japan", Name: "日本"},
		},
	}
	service, err := NewService(catalog, &postStub{}, &cacheStub{})
	if err != nil {
		t.Fatalf("new service failed: %v", err)
	}
	body, err := service.GenerateLLMs(context.Background(), "https://0xsim.shop")
	if err != nil {
		t.Fatalf("generate llms failed: %v", err)
	}
	if strings.Contains(body, "免实名") || strings.Contains(body, "插卡即用") || strings.Contains(body, "日本") {
		t.Fatalf("stale copy leaked into llms.txt: %s", body)
	}
	if !strings.Contains(body, "英国及欧洲") {
		t.Fatalf("us-eu title missing: %s", body)
	}
}

func TestGenerateCachesRenderedDocument(t *testing.T) {
	catalog := &catalogStub{}
	posts := &postStub{}
	cache := &cacheStub{}
	service, err := NewService(catalog, posts, cache)
	if err != nil {
		t.Fatalf("new service failed: %v", err)
	}

	document, err := service.Generate(context.Background(), "https://example.com/")
	if err != nil {
		t.Fatalf("generate failed: %v", err)
	}
	if cache.setKey != "sitemap:xml:https://example.com" {
		t.Fatalf("cache key got %q", cache.setKey)
	}
	if cache.setValue != document || cache.setValue == "" {
		t.Fatal("rendered document was not written to cache")
	}
	if cache.setTTL != 5*time.Minute {
		t.Fatalf("cache ttl got %s", cache.setTTL)
	}
	if catalog.calls != 2 || posts.calls != 1 {
		t.Fatalf("cache miss source calls: catalog=%d posts=%d", catalog.calls, posts.calls)
	}
}
