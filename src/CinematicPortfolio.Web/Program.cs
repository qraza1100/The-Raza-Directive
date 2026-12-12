using Microsoft.AspNetCore.StaticFiles;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllersWithViews();

var app = builder.Build();

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    app.UseHsts();
}

// The cinematic experience is a fully static client-side application living in
// wwwroot. MVC exists for routing conventions, error handling and any future
// server-side endpoints. Publishing wwwroot alone yields a static site that can
// be deployed directly to Cloudflare Pages.
var contentTypes = new FileExtensionContentTypeProvider();
contentTypes.Mappings[".glb"]  = "model/gltf-binary";
contentTypes.Mappings[".gltf"] = "model/gltf+json";
contentTypes.Mappings[".hdr"]  = "application/octet-stream";
contentTypes.Mappings[".exr"]  = "application/octet-stream";

app.UseDefaultFiles(); // serves wwwroot/index.html at "/"
app.UseStaticFiles(new StaticFileOptions
{
    ContentTypeProvider = contentTypes,
    // Code and data revalidate on every load (a 304 when unchanged), so an update is never masked by a stale
    // cached module; heavy assets (models, textures, audio) keep normal caching.
    OnPrepareResponse = ctx =>
    {
        var ext = Path.GetExtension(ctx.File.Name).ToLowerInvariant();
        if (ext is ".js" or ".css" or ".html" or ".json")
            ctx.Context.Response.Headers.CacheControl = "no-cache";
    }
});

app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");

app.Run();
