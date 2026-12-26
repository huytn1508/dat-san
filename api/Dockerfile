# Bước 1: build bằng SDK. Bước 2: chỉ chép kết quả sang ảnh chạy, nhỏ hơn và không kèm mã nguồn.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/DatSan.Api/DatSan.Api.csproj src/DatSan.Api/
RUN dotnet restore src/DatSan.Api -r linux-x64 -p:PublishReadyToRun=true
COPY src/ src/
# ReadyToRun: dịch sẵn ra mã máy, để API bật dậy nhanh hơn sau khi ngủ.
RUN dotnet publish src/DatSan.Api -c Release -r linux-x64 --self-contained false -p:PublishReadyToRun=true -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# Không chạy bằng root. Cổng dưới 1024 cần quyền cao hơn nên dùng 8080.
USER $APP_UID
ENV PORT=8080
ENTRYPOINT ["dotnet", "DatSan.Api.dll"]
