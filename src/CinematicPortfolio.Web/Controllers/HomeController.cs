using System.Diagnostics;
using CinematicPortfolio.Web.Models;
using Microsoft.AspNetCore.Mvc;

namespace CinematicPortfolio.Web.Controllers;

public class HomeController : Controller
{
    /// <summary>Standard mode — served by the static default file (wwwroot/index.html).</summary>
    public IActionResult Index() => Redirect("~/index.html");

    /// <summary>Cinematic mode — immersive Three.js experience.</summary>
    public IActionResult Cinematic() => Redirect("~/cinematic.html");

    [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
    public IActionResult Error() =>
        View(new ErrorViewModel { RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier });
}
