using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace JogoDoBanheiro
{
    // Contador público gratuito (o mesmo da versão web): guarda só o total de pessoas e de partidas.
    public static class Metricas
    {
        const string Base = "https://abacus.jasoncameron.dev";
        public static string Namespace = "jogo-do-banheiro-maiconaltircanal";
        const string ChaveRegistro = @"Software\JogoDoBanheiro";

        public static int Jogadores = -1;
        public static int Partidas = -1;
        public static bool Desligado;

        static int Contador(string acao, string chave)
        {
            if (Desligado) return -1;
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(Base + "/" + acao + "/" + Namespace + "/" + chave);
                req.UserAgent = "JogoDoBanheiro/" + Updater.AtualTexto;
                req.Timeout = 6000;
                req.ReadWriteTimeout = 6000;
                using (WebResponse resp = req.GetResponse())
                using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    Match m = Regex.Match(sr.ReadToEnd(), "\"value\"\\s*:\\s*(\\d+)");
                    return m.Success ? int.Parse(m.Groups[1].Value) : -1;
                }
            }
            catch { return -1; }
        }

        // Conta a pessoa uma vez por computador (marca no registro) e lê o total de partidas.
        public static void Iniciar()
        {
            bool novo = true;
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(ChaveRegistro))
                    novo = k == null || k.GetValue("JogadorContado") == null;
            }
            catch { }

            int jog = Contador(novo ? "hit" : "get", "jogadores");
            if (novo && jog >= 0)
            {
                try
                {
                    using (RegistryKey k = Registry.CurrentUser.CreateSubKey(ChaveRegistro))
                        k.SetValue("JogadorContado", 1);
                }
                catch { }
            }
            Jogadores = jog;
            Partidas = Contador("get", "partidas");
        }

        public static void ContarPartida()
        {
            int v = Contador("hit", "partidas");
            if (v >= 0) Partidas = v;
        }

        public static string Texto()
        {
            if (Jogadores < 0 && Partidas < 0) return "";
            int p = Math.Max(0, Partidas), j = Math.Max(0, Jogadores);
            System.Globalization.CultureInfo br = new System.Globalization.CultureInfo("pt-BR");
            return p.ToString("N0", br) + (p == 1 ? " partida jogada" : " partidas jogadas") +
                   " por " + j.ToString("N0", br) + (j == 1 ? " pessoa" : " pessoas");
        }

        // Contato com o desenvolvedor (abre o WhatsApp direto)
        public const string WhatsApp = "5545999502838";

        public static void AbrirWhatsApp(string titulo)
        {
            string msg = "Olá! Joguei o " + titulo + " e queria falar com o desenvolvedor.";
            try { Process.Start("https://wa.me/" + WhatsApp + "?text=" + Uri.EscapeDataString(msg)); }
            catch { }
        }
    }
}
