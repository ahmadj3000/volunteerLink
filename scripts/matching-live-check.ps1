# Live check for GET /me/recommendations with a real Cognito user.
# Run it once with a volunteer test user (expect 200) and once with an NGO test user (expect 403).
# The password is read from the keyboard and is never stored or echoed.
#
#   aws sso login --sso-session vl
#   .\scripts\matching-live-check.ps1
#
# Needs ALLOW_USER_PASSWORD_AUTH on the vl-web app client (test-only flow).

$ClientId = "6blnjutulha6k2gr0d1lf5fe9f"
$Api      = "https://57bc1lggo1.execute-api.us-east-1.amazonaws.com"

$Email  = Read-Host "Test user email"
$Secure = Read-Host "Password" -AsSecureString
$Plain  = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
            [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure))

$Token = aws cognito-idp initiate-auth --client-id $ClientId --auth-flow USER_PASSWORD_AUTH `
  --auth-parameters "USERNAME=$Email,PASSWORD=$Plain" `
  --query "AuthenticationResult.AccessToken" --output text --profile vl-ngo --no-cli-pager
$Plain = $null

if (-not $Token -or $Token -eq "None") { Write-Host "Sign-in failed (check the user, password, or that USER_PASSWORD_AUTH is still enabled)."; exit 1 }

try {
  $r = Invoke-WebRequest -Uri "$Api/me/recommendations?limit=5" -Headers @{ Authorization = "Bearer $Token" } -UseBasicParsing
  Write-Host "HTTP $($r.StatusCode)"
  $r.Content | ConvertFrom-Json | ConvertTo-Json -Depth 5
} catch {
  $code = $_.Exception.Response.StatusCode.value__
  Write-Host "HTTP $code"
  $_.ErrorDetails.Message
}
